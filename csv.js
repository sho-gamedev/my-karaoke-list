import {KEY_RANGE,saveSong} from './domain.js';
export const CSV_LIMITS=Object.freeze({bytes:10*1024*1024,rows:10000,preview:100});
export const CSV_COLUMNS=Object.freeze([
  {field:'artistName',label:'csvArtist',required:true},
  {field:'artistReading',label:'csvArtistReading',required:true},
  {field:'title',label:'csvTitle',required:true},
  {field:'reading',label:'csvReading',required:true},
  {field:'key',label:'key',required:false},
  {field:'memo',label:'csvMemo',required:false}
]);
// Carry a physical source line and a master-text code without exposing parser internals to the UI.
function csvError(code,line=1){const error=Error(code);error.csvCode=code;error.line=line;return error;}
// Parse quoted commas, escaped quotes and multiline fields while retaining physical source line numbers.
export function parseCsv(text){
  if(new TextEncoder().encode(text).byteLength>CSV_LIMITS.bytes)throw csvError('csvTooLarge');
  text=text.replace(/^\uFEFF/,'');const rows=[];let fields=[],value='',quoted=false,closed=false,line=1,start=1;
  // Complete a logical record, ignoring only genuinely blank physical lines.
  const finish=()=>{fields.push(value);if(!(fields.length===1&&!fields[0].trim()))rows.push({line:start,values:fields});fields=[];value='';closed=false;if(rows.length>CSV_LIMITS.rows+1)throw csvError('csvTooMany',start);};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'){if(text[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}
      else if(c==='\r'||c==='\n'){value+=c;if(c==='\r'&&text[i+1]==='\n'){value+='\n';i++;}line++;}
      else value+=c;
    }else if(c===','){fields.push(value);value='';closed=false;}
    else if(c==='\r'||c==='\n'){finish();if(c==='\r'&&text[i+1]==='\n')i++;line++;start=line;}
    else if(c==='"'){if(value||closed)throw csvError('csvQuotes',line);quoted=true;}
    else{if(closed)throw csvError('csvQuotes',line);value+=c;}
  }
  if(quoted)throw csvError('csvQuotes',start);
  if(fields.length||value||closed)finish();return rows;
}
// Validate the full import against the current artist registry, leaving canonical data untouched.
export function inspectCsv(text,data,headers){
  const parsed=parseCsv(text);if(!parsed.length)throw csvError('csvHeader');
  const actual=parsed[0].values.map(v=>v.trim());
  if(actual.length!==headers.length||new Set(actual).size!==headers.length||headers.some(h=>!actual.includes(h)))throw csvError('csvHeader',parsed[0].line);
  const positions=headers.map(h=>actual.indexOf(h));const errors=[],warnings=[],rows=[];
  const artists=new Map(data.artists.map(a=>[a.name,a.reading]));
  for(const record of parsed.slice(1)){
    if(record.values.length!==CSV_COLUMNS.length){errors.push({code:'csvColumnCount',line:record.line});continue;}
    const row={line:record.line};for(let i=0;i<CSV_COLUMNS.length;i++)row[CSV_COLUMNS[i].field]=record.values[positions[i]];
    for(const column of CSV_COLUMNS)if(column.field!=='memo')row[column.field]=row[column.field].trim();
    const missing=CSV_COLUMNS.filter(c=>c.required&&!row[c.field]);
    for(const column of missing)errors.push({code:'csvRequired',line:row.line,column:column.label});
    const rawKey=row.key;row.key=rawKey===''?KEY_RANGE.initial:Number(rawKey);
    if(rawKey!==''&&!/^[+-]?\d+$/.test(rawKey)||!Number.isInteger(row.key)||row.key<KEY_RANGE.min||row.key>KEY_RANGE.max)errors.push({code:'csvKey',line:row.line});
    if(row.artistName&&row.artistReading){
      if(artists.has(row.artistName)&&artists.get(row.artistName)!==row.artistReading)warnings.push({code:'csvArtistMismatch',line:row.line});
      if(!artists.has(row.artistName))artists.set(row.artistName,row.artistReading);
      row.artistReading=artists.get(row.artistName);
    }
    rows.push(row);
  }
  if(!rows.length&&!errors.length)errors.push({code:'csvNoRows',line:parsed[0].line});
  return {rows,errors,warnings,newArtists:new Set(rows.filter(r=>!data.artists.some(a=>a.name===r.artistName)).map(r=>r.artistName)).size};
}
// Append validated rows using the same song contract as manual registration; commit is left to the caller.
export function appendCsv(data,inspection,env){
  if(inspection.errors.length||!inspection.rows.length)throw csvError('csvInvalid');
  return inspection.rows.reduce((next,row)=>saveSong(next,row,env),data);
}
// Produce an Excel-friendly UTF-8 BOM template containing only the supported header row.
export function csvTemplate(headers){return '\uFEFF'+headers.map(v=>'"'+v.replaceAll('"','""')+'"').join(',')+'\r\n';}
