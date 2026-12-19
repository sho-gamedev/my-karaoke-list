export const KEY_RANGE = Object.freeze({min:-6,max:6,initial:0});
// Create the versioned canonical collection without sample user records.
export function emptyData() { return {version:1,artists:[],songs:[],lists:[]}; }
// Normalize query text without modifying the stored display text.
export function normalize(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0)-0x60)).trim();
}
// Validate and return a new collection; artists are referenced rather than copied into songs.
export function saveSong(data, input, {id = () => crypto.randomUUID(), now = () => new Date().toISOString()} = {}) {
  const title = input.title.trim(), reading = input.reading.trim();
  if (!title || !reading || !Number.isInteger(input.key) || input.key < KEY_RANGE.min || input.key > KEY_RANGE.max) throw Error('Invalid song input');
  const previous = input.id ? data.songs.find(s => s.id === input.id) : null;
  if (input.id && !previous) throw Error('Unknown song');
  let artist = data.artists.find(a => a.id === input.artistId);
  let artists = data.artists;
  const stamp = now();
  if (input.artistId && !artist) throw Error('Unknown artist');
  if (!artist) {
    const name = input.artistName.trim(), artistReading = input.artistReading.trim();
    if (!name || !artistReading) throw Error('Invalid artist input');
    artist = data.artists.find(a => a.name === name);
    if (!artist) { artist = {id:id(),name,reading:artistReading,createdAt:stamp,updatedAt:stamp}; artists = [...artists, artist]; }
  }
  const song = {id:previous?.id || id(),artistId:artist.id,title,reading,key:input.key,memo:input.memo || '',createdAt:previous?.createdAt || stamp,updatedAt:stamp};
  return {...data,artists,songs:previous ? data.songs.map(s => s.id === song.id ? song : s) : [...data.songs,song]};
}
// Remove a song and its membership references together, retaining other canonical records.
export function deleteSong(data, id) {
  return {...data,songs:data.songs.filter(s => s.id !== id),lists:data.lists.map(l => ({...l,songIds:l.songIds.filter(value => value !== id)}))};
}
// Rename an artist once so all songs continue referencing the same canonical record.
export function editArtist(data,id,name,reading,now=()=>new Date().toISOString()) {
  name=name.trim();reading=reading.trim();
  if(!name||!reading||!data.artists.some(a=>a.id===id))throw Error('Invalid artist');
  if(data.artists.some(a=>a.id!==id&&a.name===name))throw Error('Duplicate artist name');
  return {...data,artists:data.artists.map(a=>a.id===id?{...a,name,reading,updatedAt:now()}:a)};
}
// Create or rename a list without duplicating song data.
export function saveList(data,name,listId=null,id=()=>crypto.randomUUID(),now=()=>new Date().toISOString()) {
  name=name.trim();if(!name)throw Error('List name required');
  if(data.lists.some(l=>l.id!==listId&&l.name===name))throw Error('Duplicate list name');
  if(listId&&!data.lists.some(l=>l.id===listId))throw Error('Unknown list');
  const stamp=now();
  return {...data,lists:listId?data.lists.map(l=>l.id===listId?{...l,name,updatedAt:stamp}:l):[...data.lists,{id:id(),name,songIds:[],createdAt:stamp,updatedAt:stamp}]};
}
// Delete only the list container, keeping all canonical songs.
export function deleteList(data,id) {return {...data,lists:data.lists.filter(l=>l.id!==id)};}
// Apply membership changes atomically; reject unknown references and deduplicate additions.
export function changeMembership(data,listId,ids,remove=false,now=()=>new Date().toISOString()) {
  if(!data.lists.some(l=>l.id===listId)||ids.some(id=>!data.songs.some(s=>s.id===id)))throw Error('Unknown membership reference');
  const selected=new Set(ids);
  return {...data,lists:data.lists.map(l=>l.id!==listId?l:{...l,songIds:remove?l.songIds.filter(id=>!selected.has(id)):[...new Set([...l.songIds,...ids])],updatedAt:now()})};
}
// Derive filtered song rows and ordered artist groups from canonical records.
export function querySongs(data, query='', order='asc') {
  const artists = new Map(data.artists.map(a => [a.id,a]));
  const needle = normalize(query);
  const collator = new Intl.Collator('ja');
  const compare = (a,b) => {
    const result = order === 'newest' || order === 'oldest'
      ? a.createdAt.localeCompare(b.createdAt)
      : collator.compare(normalize(a.reading),normalize(b.reading));
    return (order === 'desc' || order === 'newest' ? -result : result) || a.id.localeCompare(b.id);
  };
  const songs = data.songs.filter(s => {
    const artist = artists.get(s.artistId);
    return [s.title,s.reading,artist.name,artist.reading].some(value => normalize(value).includes(needle));
  }).sort(compare);
  const groups = [...new Set(songs.map(s => s.artistId))].map(id => ({artist:artists.get(id),songs:songs.filter(s => s.artistId === id)})).sort((a,b)=>compare(a.artist,b.artist));
  return {songs,groups};
}
