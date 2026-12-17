// Accept user-provided script definitions or identifier references. No bundled catalog.
export class ScriptError extends Error {}
const check=(condition,message)=>{if(!condition)throw new ScriptError(message)};
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const trim=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const key=v=>trim(v,80).toLowerCase();
const number=v=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,Math.min(999,Math.floor(v))):0;
const textList=v=>Array.isArray(v)?[...new Set(v.map(x=>trim(x,35)).filter(Boolean))].slice(0,30):[];
const groupName=v=>trim(v,35).replace(/^./,x=>x.toUpperCase());
function sourceId(v){
 const k=key(v);
 check(/^[a-z0-9][a-z0-9_-]{0,79}$/.test(k),'Invalid role ID');
 return k;
}
function readEntries(raw,label){
 const entries=Array.isArray(raw)?raw:obj(raw)&&Array.isArray(raw.roles)?raw.roles:null;
 check(entries&&entries.length>0,label+' must be a non-empty JSON array (or an object with a roles array)');
 check(entries.length<=501,label+' contains too many entries');
 return entries;
}
// Only direct HTTPS links from user-supplied definitions. No server fetch, scraping or proxy.
export function imageLink(value){
 if(typeof value!=='string'||value.length>2048)return '';
 try{const u=new URL(value.trim());return u.protocol==='https:'&&!u.username&&!u.password?u.href:''}catch{return ''}
}
function def(x,sid){
 const name=trim(x.name,50),group=groupName(x.team||x.group),description=trim(x.ability??x.description,1800);
 check(name&&group&&(description||typeof x.description==='string'),'Incomplete definition for '+sid+' (name, team and ability required)');
 return {sourceId:sid,name,group,description,unresolved:false,
   nightOrder:number(x.firstNight??x.nightOrder),otherNight:number(x.otherNight??x.nightOrder),
   nightReminder:trim(x.firstNightReminder??x.nightReminder,1800),otherNightReminder:trim(x.otherNightReminder,1800),
   roleReminders:textList(x.reminders??x.roleReminders),globalReminders:textList(x.remindersGlobal??x.globalReminders),icon:[x.icon,x.imageUrl,...(Array.isArray(x.image)?x.image:[x.image])].map(imageLink).find(Boolean)||''};
}
export function parseScript(script,catalog=null){
 const entries=readEntries(script,'Script');
 const metadata=entries.find(x=>obj(x)&&x.id==='_meta')||{};
 const map=new Map();
 if(catalog!==null){
  for(const x of readEntries(catalog,'Catalog')){
   if(!obj(x)||x.id==='_meta')continue;
   const sid=sourceId(x.id??x.sourceId);
   check(!map.has(sid),'Duplicate catalog ID: '+sid);
   map.set(sid,x);
  }
 }
 const order=(v,sid)=>Array.isArray(v)?v.findIndex(x=>key(x)===sid)+1:null;
 const seen=new Set(),roles=[];
 for(const x of entries){
  if(obj(x)&&x.id==='_meta')continue;
  check(typeof x==='string'||obj(x),'Each script entry must be an ID or role object');
  const sid=sourceId(typeof x==='string'?x:(x.sourceId??x.id));
  check(!seen.has(sid),'Duplicate script ID: '+sid);seen.add(sid);
  const hasDefinition=obj(x)&&('name' in x||'team' in x||'ability' in x||'description' in x);
  const supplied=hasDefinition?x:map.get(sid);
  const role=supplied?def(supplied,sid):{sourceId:sid,name:sid,group:'Unresolved',description:'',unresolved:true,nightOrder:0,otherNight:0,nightReminder:'',otherNightReminder:'',roleReminders:[],globalReminders:[]};
  const first=order(metadata.firstNight,sid),other=order(metadata.otherNight,sid);
  if(first!==null)role.nightOrder=first;
  if(other!==null)role.otherNight=other;
  roles.push(role);
 }
 check(roles.length>0,'No roles found in script');
 check(roles.length<=200,'A script may contain up to 200 role entries');
 return {name:trim(metadata.name,60),author:trim(metadata.author,60),roles};
}
