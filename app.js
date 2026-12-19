import {KEY_RANGE,saveSong,deleteSong,querySongs,editArtist,saveList,deleteList,changeMembership} from './domain.js';
import {openRepository,loadData,persistData,loadPreferences,savePreferences} from './storage.js';
import {exportBackup,importBackup,MAX_BACKUP_BYTES} from './backup.js';
import {startPwa,pwaState,applyUpdate} from './pwa.js';
import {RELEASE} from './release.js';
import {CSV_COLUMNS,CSV_LIMITS,inspectCsv,appendCsv,csvTemplate} from './csv.js';
const texts = await fetch('./texts.json').then(r => {if(!r.ok) throw Error('Missing texts');return r.json();});
const app = document.querySelector('#app');
let db, data, preferences = loadPreferences(), query = '', expanded = new Set(), baseline = '', busy = false;
let page='library',activeList=null;
// Select preferences by screen scope; all list details share their own settings.
function viewPreferences(){return preferences[page==='library'?'library':'lists'];}
// Scope canonical records to the active list without copying song fields into it.
function visibleData(){return activeList?{...data,songs:data.songs.filter(s=>data.lists.find(l=>l.id===activeList)?.songIds.includes(s.id))}:data;}
// Resolve master text and interpolate counts without embedding user content as markup.
function t(key, values={}) { return (texts[key] ?? '?').replace(/\{(\w+)\}/g,(_,k)=>String(values[k] ?? '?')); }
// Create a safe text node element with optional CSS class.
function el(tag,text='',className='') {const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;return node;}
// Construct a labeled action and attach its handler.
function button(text,action,className='') {const node=el('button',text,className);node.type='button';node.addEventListener('click',()=>{if(!busy)action();});return node;}
// Render signed pitch offsets consistently in cards and the editor.
function pitch(value) {return value>0?`+${value}`:String(value);}
// Store optional view preferences while keeping the current session usable on storage failure.
function remember() {try{savePreferences(preferences);}catch{document.querySelector('#status').textContent=t('error');}}
// Generate a library shell and an accessible editor, without replacing the search field on each keystroke.
function mount() {
  app.replaceChildren();app.removeAttribute('aria-busy');
  const header=el('header');header.append(el('h1',t('app')),el('div',t('subtitle'),'muted'));
  const nav=el('nav','','modes');nav.setAttribute('aria-label',t('navigation'));
  for(const value of ['library','lists','settings']){const tab=button(t(value),()=>{page=value;activeList=null;query='';expanded.clear();mount();});tab.setAttribute('aria-pressed',String(page===value));nav.append(tab);}
  app.append(header,nav);
  if(page==='settings'){renderSettings();appendShared();return;}
  const tools=el('div','','toolbar');
  if(page==='lists'&&!activeList){tools.append(el('h2',t('lists')),button(t('createList'),()=>openListEditor(),'primary'));app.append(tools);const entries=el('section');for(const list of data.lists){const row=button('',()=>{activeList=list.id;query='';expanded.clear();mount();},'song');row.append(el('span',list.name),el('span',t('count',{count:list.songIds.length}),'badge'));entries.append(row);}if(!data.lists.length)entries.append(el('p',t('emptyLists'),'empty'));app.append(entries);appendShared();return;}
  const current=activeList?data.lists.find(l=>l.id===activeList):null;
  tools.append(el('h2',current?.name||t('flat')),button(t(current?'addSongs':'add'),()=>current?openMembership():openEditor(),'primary'));
  if(current){const actions=el('div','','toolbar');actions.append(button(t('backLists'),()=>{activeList=null;query='';mount();}),button(t('renameList'),()=>openListEditor(current)),button(t('deleteList'),()=>{if(confirm(t('deleteListConfirm')))runMutation(deleteList(data,current.id));},'danger-inline'));app.append(actions);}
  const search=el('input');search.type='search';search.value=query;search.placeholder=t('search');search.setAttribute('aria-label',t('search'));search.addEventListener('input',()=>{query=search.value;renderSongs();});
  const sortRow=el('div','','toolbar');const sortLabel=el('label',t('sort'));sortLabel.htmlFor='sort';sortLabel.style.margin='0';const sort=el('select');sort.id='sort';
  for(const value of ['asc','desc','newest','oldest']){const option=el('option',t(value));option.value=value;sort.append(option);}sort.value=viewPreferences().order;
  sort.addEventListener('change',()=>{viewPreferences().order=sort.value;remember();renderSongs();});sortRow.append(sortLabel,sort);
  const modes=el('div','','modes');modes.setAttribute('aria-label',t('mode'));
  for(const value of ['grouped','flat']){const control=button(t(value),()=>{viewPreferences().mode=value;remember();renderSongs();});control.dataset.mode=value;modes.append(control);}
  const count=el('p','','count');count.id='count';const list=el('section');list.id='songs';list.setAttribute('aria-label',t('flat'));
  app.append(tools,search,sortRow,modes,count,list);appendShared();
  renderSongs();
}
// Attach shared status and modal controls to each screen.
function appendShared(){const status=el('div','','status');status.id='status';status.setAttribute('role','status');const dialog=el('dialog');dialog.id='editor';dialog.addEventListener('cancel',event=>{event.preventDefault();closeEditor();});app.append(status,el('p',t('prototype'),'notice'),dialog);}
// Derive visible rows; preserve the unfiltered accordion state during search.
function renderSongs() {
  const list=document.querySelector('#songs');list.replaceChildren();
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===viewPreferences().mode)));
  const scoped=visibleData(),result=querySongs(scoped,query,viewPreferences().order);
  document.querySelector('#count').textContent=query.trim()?t('results',{count:result.songs.length,total:scoped.songs.length}):t('total',{count:scoped.songs.length});
  if(!result.songs.length){list.append(el('p',t(scoped.songs.length?'noResults':activeList?'emptyList':'empty'),'empty'));return;}
  if(viewPreferences().mode==='flat') {const container=el('div','','collection');for(const song of result.songs)container.append(songRow(song,true));list.append(container);return;}
  for(const group of result.groups){
    const details=el('details','','collection');details.open=Boolean(query.trim())||expanded.has(group.artist.id);
    const summary=el('summary',group.artist.name);summary.append(el('span',t('count',{count:group.songs.length})));details.append(summary);
    details.addEventListener('toggle',()=>{if(details.isConnected&&!query.trim()){if(details.open)expanded.add(group.artist.id);else expanded.delete(group.artist.id);}});
    details.append(button(t('editArtist'),()=>openArtistEditor(group.artist)));
    for(const song of group.songs)details.append(songRow(song,false));list.append(details);
  }
}
// Build a song action using only text content, including untrusted user-entered names.
function songRow(song,showArtist) {
  const row=button('',()=>openEditor(song),'song');const body=el('span');body.append(el('span',song.title,'song-title'));
  if(showArtist)body.append(el('span',data.artists.find(a=>a.id===song.artistId).name,'artist'));
  row.append(body,el('span',`${t('key')} ${pitch(song.key)}`,'badge'));return row;
}
// Append a required or optional labeled input to the editor form.
function field(form,name,label,value='',multiline=false) {
  const caption=el('label',t(label));caption.htmlFor=name;const input=el(multiline?'textarea':'input');input.id=name;input.name=name;input.value=value;
  if(!multiline){input.required=true;input.autocomplete='off';caption.append(el('span',` * ${t('required')}`,'hint'));}
  form.append(caption,input);return input;
}
// Capture only editable form values for loss-of-input protection.
function snapshot() {return JSON.stringify([...new FormData(document.querySelector('#songForm'))]);}
// Close only after unsaved changes are explicitly discarded; prevent dismissal during a write.
function closeEditor() {if(busy)return;if(snapshot()!==baseline&&!confirm(t('discard')))return;document.querySelector('#editor').close();}
// Create a song draft with canonical artist selection and bounded key controls.
function openEditor(song) {
  const dialog=document.querySelector('#editor');dialog.replaceChildren();const form=el('form');form.id='songForm';form.append(el('h2',t(song?'edit':'create')));
  const artistLabel=el('label',t('choose'));artistLabel.htmlFor='artistId';const select=el('select');select.id='artistId';select.name='artistId';
  const blank=el('option',t('newArtist'));blank.value='';select.append(blank);
  for(const artist of [...data.artists].sort((a,b)=>a.name.localeCompare(b.name,'ja'))){const option=el('option',artist.name);option.value=artist.id;select.append(option);}select.value=song?.artistId||'';
  form.append(artistLabel,select,el('p',t('artistHint'),'hint'));
  const artistName=field(form,'artistName','artist'),artistReading=field(form,'artistReading','artistReading');
  // Use one artist reference when a candidate is selected, rather than copying its values into the saved song.
  const updateArtist=()=>{const artist=data.artists.find(a=>a.id===select.value);for(const [input,value]of [[artistName,artist?.name],[artistReading,artist?.reading]]){input.value=value||'';input.disabled=Boolean(artist);}};
  select.addEventListener('change',updateArtist);updateArtist();
  field(form,'title','title',song?.title||'');field(form,'reading','reading',song?.reading||'');
  const keyCaption=el('label',t('key'));keyCaption.htmlFor='key';form.append(keyCaption);const keyRow=el('div','','key-control');let key=song?.key??KEY_RANGE.initial;
  const keyInput=el('input');keyInput.type='hidden';keyInput.name='key';const output=el('output');output.id='key';output.setAttribute('aria-live','polite');
  const minus=button('−',()=>{key--;updateKey();}),plus=button('+',()=>{key++;updateKey();});minus.setAttribute('aria-label',t('decrease'));plus.setAttribute('aria-label',t('increase'));
  // Reflect draft pitch and boundary availability in a single place.
  const updateKey=()=>{keyInput.value=String(key);output.value=pitch(key);minus.disabled=key<=KEY_RANGE.min;plus.disabled=key>=KEY_RANGE.max;};updateKey();keyRow.append(minus,output,plus,keyInput);form.append(keyRow,el('p',t('keyHint'),'hint'));
  field(form,'memo','memo',song?.memo||'',true);const error=el('p','','error');error.setAttribute('role','alert');form.append(error);
  const actions=el('div','','actions');const cancel=button(t('cancel'),closeEditor);const save=el('button',t('save'),'primary');save.type='submit';actions.append(cancel,save);form.append(actions);
  // Commit before replacing the in-memory snapshot; failed writes retain the form and existing collection.
  const commit=async(next,message)=>{busy=true;save.disabled=true;cancel.disabled=true;if(remove)remove.disabled=true;try{data=await persistData(db,next,data.revision??0);dialog.close();mount();document.querySelector('#status').textContent=t(message);}catch(cause){error.textContent=t(cause.code==='CONFLICT'?'conflict':'error');}finally{busy=false;save.disabled=false;cancel.disabled=false;if(remove)remove.disabled=false;}};
  const remove=song?button(t('delete'),()=>{if(confirm(t('deleteConfirm')))commit(deleteSong(data,song.id),'deleted');},'danger'):null;if(remove)form.append(remove);
  if(song){const memberships=data.lists.filter(l=>l.songIds.includes(song.id));form.append(el('p',`${t('belongsTo')} ${memberships.map(l=>l.name).join(' / ')||t('none')}`,'hint'));if(activeList)form.append(button(t('removeSong'),()=>{if(confirm(t('removeConfirm')))commit(changeMembership(data,activeList,[song.id],true),'saved');},'danger'));}
  form.addEventListener('submit',event=>{event.preventDefault();if(busy)return;try{const values=Object.fromEntries(new FormData(form));const next=saveSong(data,{...values,id:song?.id,key:Number(values.key)});commit(next,'saved');}catch(cause){error.textContent=`${t('error')} (${cause.message})`;}});
  dialog.append(form);baseline=snapshot();dialog.showModal();
}
// Persist a mutation against the loaded revision and surface conflicts without overwriting newer data.
async function runMutation(next){if(busy)return;busy=true;try{data=await persistData(db,next,data.revision??0);if(activeList&&!data.lists.some(l=>l.id===activeList))activeList=null;mount();document.querySelector('#status').textContent=t('saved');}catch(error){document.querySelector('#status').textContent=t(error.code==='CONFLICT'?'conflict':'error');}finally{busy=false;}}
// Build a reusable mutation form whose draft survives failed saves.
function mutationForm(title,build,create,saveLabel='save'){const dialog=document.querySelector('#editor');dialog.replaceChildren();const form=el('form');form.id='songForm';form.append(el('h2',title));build(form);const error=el('p','','error');error.setAttribute('role','alert');const actions=el('div','','actions');const cancel=button(t('cancel'),closeEditor),save=el('button',t(saveLabel),'primary');save.type='submit';actions.append(cancel,save);form.append(error,actions);form.addEventListener('submit',async event=>{event.preventDefault();if(busy)return;try{const next=create(new FormData(form));busy=true;save.disabled=true;cancel.disabled=true;data=await persistData(db,next,data.revision??0);dialog.close();mount();document.querySelector('#status').textContent=t('saved');}catch(cause){error.textContent=cause.code==='CONFLICT'?t('conflict'):`${t('error')} (${cause.message})`;}finally{busy=false;save.disabled=false;cancel.disabled=false;}});dialog.append(form);baseline=snapshot();dialog.showModal();}
// Edit canonical artist fields explicitly, with clear impact on all associated songs.
function openArtistEditor(artist){mutationForm(t('editArtist'),form=>{form.append(el('p',t('artistImpact'),'hint'));field(form,'name','artist',artist.name);field(form,'reading','artistReading',artist.reading);},values=>editArtist(data,artist.id,values.get('name'),values.get('reading')));}
// Create or rename a list while keeping its membership untouched.
function openListEditor(list){mutationForm(t(list?'renameList':'createList'),form=>field(form,'name','listName',list?.name||''),values=>saveList(data,values.get('name'),list?.id));}
// Search the full library and add multiple selected songs in one committed membership update.
function openMembership(){const list=data.lists.find(l=>l.id===activeList);mutationForm(t('addSongs'),form=>{const search=el('input');search.type='search';search.placeholder=t('search');search.setAttribute('aria-label',t('search'));const rows=el('div');const selected=new Set();
  // Rebuild matching rows while keeping selection across different search queries.
  const draw=()=>{rows.replaceChildren();const matches=querySongs(data,search.value).songs;if(!matches.length)rows.append(el('p',t('noResults')));for(const song of matches){const label=el('label','','check-row');const check=el('input');check.type='checkbox';check.value=song.id;check.checked=list.songIds.includes(song.id)||selected.has(song.id);check.disabled=list.songIds.includes(song.id);check.addEventListener('change',()=>{if(check.checked)selected.add(song.id);else selected.delete(song.id);hidden.value=JSON.stringify([...selected]);});label.append(check,el('span',`${song.title} / ${data.artists.find(a=>a.id===song.artistId).name}${check.disabled?' · '+t('alreadyAdded'):''}`));rows.append(label);}};
  const hidden=el('input');hidden.type='hidden';hidden.name='selected';hidden.value='[]';search.addEventListener('input',draw);form.append(search,rows,hidden);draw();},values=>changeMembership(data,activeList,JSON.parse(values.get('selected'))));}
// Show file-based data transfer and installation guidance separately from song management.
function renderSettings(){
  const section=el('section');section.append(el('h2',t('backup')),el('p',t('backupHint'),'hint'),button(t('exportBackup'),downloadBackup,'primary full'));
  const label=el('label',t('importBackup'));label.htmlFor='backupFile';const file=el('input');file.id='backupFile';file.type='file';file.accept='.json,application/json';
  file.addEventListener('change',()=>{const chosen=file.files[0];file.value='';if(chosen&&!busy)prepareRestore(chosen);});section.append(label,file);
  section.append(el('h2',t('csvHeading'),'section-title'),el('p',t('csvHint'),'hint'),button(t('csvTemplate'),()=>downloadFile(csvTemplate(CSV_COLUMNS.map(c=>t(c.label))),'my-karaoke-list-template.csv','text/csv;charset=utf-8'),'full'));
  const csvLabel=el('label',t('csvSelect'));csvLabel.htmlFor='csvFile';const csvFile=el('input');csvFile.id='csvFile';csvFile.type='file';csvFile.accept='.csv,text/csv';
  csvFile.addEventListener('change',()=>{const chosen=csvFile.files[0];csvFile.value='';if(chosen&&!busy)prepareCsv(chosen);});section.append(csvLabel,csvFile);
  section.append(el('h2',t('install'),'section-title'),el('p',t('installHint'),'hint'),el('p',t('offlineHint'),'hint'));
  const state=el('p',t(pwaState.status));state.id='pwaStatus';const update=button(t('applyUpdate'),()=>{if(confirm(t('updateConfirm')))applyUpdate();});update.id='applyUpdate';update.hidden=!pwaState.waiting;
  section.append(state,update,el('p',`${t('version')} ${RELEASE}`,'hint'));app.append(section);
}
// Request a local file download without confusing browser initiation with completed file saving.
function downloadFile(content,name,type){const url=URL.createObjectURL(new Blob([content],{type}));const link=el('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);document.querySelector('#status').textContent=t('downloadRequested');}
// Show a bounded, text-only preview while validating every row before offering atomic append.
async function prepareCsv(file){
  busy=true;
  try{
    if(file.size>CSV_LIMITS.bytes)throw Object.assign(Error('CSV too large'),{csvCode:'csvTooLarge',line:1});
    let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}catch{throw Object.assign(Error('Invalid UTF-8'),{csvCode:'csvEncoding',line:1});}
    const inspection=inspectCsv(text,data,CSV_COLUMNS.map(c=>t(c.label)));
    // Keep diagnostics separate from the editable user data, and never silently skip a bad row.
    const build=form=>{
      form.append(el('p',t('csvSummary',{songs:inspection.rows.length,artists:inspection.newArtists})),el('p',t('csvAppendHint'),'hint'));
      for(const issue of inspection.errors.slice(0,CSV_LIMITS.preview))form.append(el('p',csvIssue(issue),'error'));
      for(const issue of inspection.warnings.slice(0,CSV_LIMITS.preview))form.append(el('p',csvIssue(issue),'hint'));
      if(inspection.errors.length>CSV_LIMITS.preview||inspection.warnings.length>CSV_LIMITS.preview)form.append(el('p',t('csvMoreIssues',{limit:CSV_LIMITS.preview}),'hint'));
      const wrap=el('div','','csv-preview');const table=el('table');const head=el('tr');head.append(el('th',t('csvLine')));for(const c of CSV_COLUMNS)head.append(el('th',t(c.label)));const thead=el('thead');thead.append(head);table.append(thead);const body=el('tbody');
      for(const row of inspection.rows.slice(0,CSV_LIMITS.preview)){const tr=el('tr');tr.append(el('td',String(row.line)));for(const c of CSV_COLUMNS)tr.append(el('td',String(row[c.field])));body.append(tr);}table.append(body);wrap.append(table);form.append(wrap);
      if(inspection.rows.length>CSV_LIMITS.preview)form.append(el('p',t('csvPreviewLimit',{limit:CSV_LIMITS.preview}),'hint'));
    };
    mutationForm(t('csvPreview'),build,()=>appendCsv(data,inspection),'csvAppend');
    if(inspection.errors.length){document.querySelector('#songForm button[type="submit"]').disabled=true;document.querySelector('#songForm').addEventListener('submit',event=>{event.preventDefault();event.stopImmediatePropagation();},true);}
  }catch(error){document.querySelector('#status').textContent=error.csvCode?csvIssue({code:error.csvCode,line:error.line}):t('csvFailed');}
  finally{busy=false;}
}
// Translate source diagnostics from the text master using physical CSV line numbers.
function csvIssue(issue){return t('csvIssue',{line:issue.line,reason:t(issue.code,{column:issue.column?t(issue.column):'',min:KEY_RANGE.min,max:KEY_RANGE.max})});}
// Download a freshly read snapshot so a backup never silently omits another tab's committed changes.
async function downloadBackup(){
  busy=true;
  try{const current=await loadData(db);downloadFile(exportBackup(current),`my-karaoke-list-${new Date().toISOString().replace(/[:.]/g,'-')}.json`,'application/json');}
  catch{document.querySelector('#status').textContent=t('backupFailed');}
  finally{busy=false;}
}
// Validate a selected file in full, then offer an explicit destructive replacement with a backup action.
async function prepareRestore(file){
  busy=true;
  try{
    if(file.size>MAX_BACKUP_BYTES)throw Error('Backup file too large');
    const candidate=importBackup(await file.text());
    mutationForm(t('restoreTitle'),form=>{
      form.append(el('p',t('restoreWarning'),'error'),el('p',t('restoreCounts',{artists:candidate.artists.length,songs:candidate.songs.length,lists:candidate.lists.length})),el('p',t('currentCounts',{songs:data.songs.length,lists:data.lists.length})),button(t('exportBeforeRestore'),downloadBackup,'full'));
      const label=el('label','','check-row'),check=el('input');check.type='checkbox';check.name='ack';check.required=true;label.append(check,el('span',t('restoreAcknowledgement')));form.append(label);
    },()=>candidate,'replaceAll');
  }catch{document.querySelector('#status').textContent=t('invalidBackup');}
  finally{busy=false;}
}
// Refresh only the update controls; never replace a draft when a new worker arrives.
window.addEventListener('pwa-state',()=>{const label=document.querySelector('#pwaStatus'),update=document.querySelector('#applyUpdate');if(label)label.textContent=t(pwaState.status);if(update)update.hidden=!pwaState.waiting;});
// Warn before tab navigation only while a draft differs from its starting values.
window.addEventListener('beforeunload',event=>{if(document.querySelector('#editor')?.open&&(busy||snapshot()!==baseline)){event.preventDefault();event.returnValue='';}});
try {db=await openRepository();data=await loadData(db);mount();startPwa();}
catch(error){app.removeAttribute('aria-busy');app.replaceChildren(el('p',t('loadError'),'error'));console.error(error);}
