import {emptyData} from './domain.js';
// Open the local repository and create its transaction store on first use.
export function openRepository() {
  return new Promise((resolve,reject) => {
    const request = indexedDB.open('karaoke-list',1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('Database upgrade blocked'));
    request.onsuccess = () => resolve(request.result);
  });
}
// Read a canonical snapshot; absence is distinct from a failed read.
export function loadData(db) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction('records');
    const request = tx.objectStore('records').get('data');
    tx.oncomplete = () => resolve(request.result ?? emptyData());
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}
// Report success only after the entire snapshot transaction is committed.
export function persistData(db,data,expectedRevision=0) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction('records','readwrite');
    const store=tx.objectStore('records');let conflict=false;const revision=expectedRevision+1;
    const request=store.get('data');
    request.onsuccess=()=>{
      if((request.result?.revision??0)!==expectedRevision){conflict=true;tx.abort();return;}
      store.put({...data,revision},'data');
    };
    tx.oncomplete = () => resolve({...data,revision});
    tx.onabort = () => {const error=conflict?Error('Data changed in another tab. Reload before editing.'):tx.error;if(conflict)error.code='CONFLICT';reject(error);};
    tx.onerror = () => reject(tx.error);
  });
}
// Read optional presentation preferences without making library access depend on them.
export function loadPreferences() {
  try {const p=JSON.parse(localStorage.getItem('karaoke-preferences'))||{};return {library:cleanPreference(p.library||p),lists:cleanPreference(p.lists||{})};}
  catch {return {library:cleanPreference({}),lists:cleanPreference({})};}
}
// Validate each presentation scope, preserving legacy library preferences.
function cleanPreference(p) {return {mode:p.mode==='flat'?'flat':'grouped',order:['asc','desc','newest','oldest'].includes(p.order)?p.order:'asc'};}
// Persist noncanonical presentation settings separately from library data.
export function savePreferences(preferences) { localStorage.setItem('karaoke-preferences',JSON.stringify(preferences)); }
