import {KEY_RANGE} from './domain.js';
export const BACKUP_FORMAT='my-karaoke-list';
export const BACKUP_VERSION=1;
export const MAX_BACKUP_BYTES=10*1024*1024;
// Reject invalid values before constructing an allowlisted canonical snapshot.
function requireValue(condition,message){if(!condition)throw Error(message);}
// Validate nonempty identity/name fields without correcting the user's original text.
function requiredText(value){return typeof value==='string'&&Boolean(value.trim());}
// Keep only valid timestamps in their original representation for lossless round trips.
function timestamp(value){return typeof value==='string'&&Number.isFinite(Date.parse(value));}
// Validate collection identities and return a set for reference checks.
function collectionIds(records){const ids=new Set();for(const record of records){requireValue(record&&typeof record==='object'&&!Array.isArray(record)&&requiredText(record.id),'Invalid record');requireValue(!ids.has(record.id),'Duplicate ID');ids.add(record.id);}return ids;}
// Strip unknown fields and validate all data and references before any storage transaction begins.
export function validateData(source){
  requireValue(source&&source.version===1,'Unsupported data version');
  for(const key of ['artists','songs','lists'])requireValue(Array.isArray(source[key]),`Missing collection: ${key}`);
  const artistIds=collectionIds(source.artists),songIds=collectionIds(source.songs);collectionIds(source.lists);
  const names=new Set();
  const artists=source.artists.map(a=>{
    requireValue(requiredText(a.name)&&requiredText(a.reading)&&timestamp(a.createdAt)&&timestamp(a.updatedAt),'Invalid artist');
    requireValue(!names.has(a.name),'Duplicate artist name');names.add(a.name);
    return {id:a.id,name:a.name,reading:a.reading,createdAt:a.createdAt,updatedAt:a.updatedAt};
  });
  const songs=source.songs.map(s=>{
    requireValue(artistIds.has(s.artistId)&&requiredText(s.title)&&requiredText(s.reading)&&typeof s.memo==='string','Invalid song reference or text');
    requireValue(Number.isInteger(s.key)&&s.key>=KEY_RANGE.min&&s.key<=KEY_RANGE.max&&timestamp(s.createdAt)&&timestamp(s.updatedAt),'Invalid song values');
    return {id:s.id,artistId:s.artistId,title:s.title,reading:s.reading,key:s.key,memo:s.memo,createdAt:s.createdAt,updatedAt:s.updatedAt};
  });
  names.clear();
  const lists=source.lists.map(l=>{
    requireValue(requiredText(l.name)&&timestamp(l.createdAt)&&timestamp(l.updatedAt)&&Array.isArray(l.songIds),'Invalid list');
    requireValue(!names.has(l.name),'Duplicate list name');names.add(l.name);
    requireValue(new Set(l.songIds).size===l.songIds.length&&l.songIds.every(id=>songIds.has(id)),'Invalid membership');
    return {id:l.id,name:l.name,songIds:[...l.songIds],createdAt:l.createdAt,updatedAt:l.updatedAt};
  });
  return {version:1,artists,songs,lists};
}
// Export canonical user data only; local concurrency revisions and view settings are deliberately excluded.
export function exportBackup(data,now=()=>new Date().toISOString()){
  const text=JSON.stringify({format:BACKUP_FORMAT,backupVersion:BACKUP_VERSION,exportedAt:now(),data:validateData(data)},null,2);
  requireValue(new TextEncoder().encode(text).byteLength<=MAX_BACKUP_BYTES,'Backup file too large');return text;
}
// Parse and validate the complete file without touching existing data.
export function importBackup(text){
  requireValue(new TextEncoder().encode(text).byteLength<=MAX_BACKUP_BYTES,'Backup file too large');
  const envelope=JSON.parse(text);
  requireValue(envelope?.format===BACKUP_FORMAT&&envelope.backupVersion===BACKUP_VERSION,'Unsupported backup format');
  requireValue(timestamp(envelope.exportedAt),'Invalid export date');
  return validateData(envelope.data);
}
