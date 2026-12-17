import {parseScript,ScriptError,imageLink} from './import-script.js';
const MAX_PLAYERS = 20, MAX_ROLES = 200;
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function code(n=10) {
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), b=>ABC[b & 31]).join('');
}
function secret() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,'0')).join('');
}
const id = () => crypto.randomUUID();
const clean = (s,n=80) => typeof s === 'string' ? s.trim().slice(0,n) : '';
class Problem extends Error { constructor(message,status=400){ super(message); this.status=status; } }
const ensure = (v,msg,status=400) => { if(!v) throw new Problem(msg,status); };
const json = (data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const fail = e => e instanceof ScriptError ? json({error:e.message},400) : e instanceof Problem ? json({error:e.message},e.status):json({error:'Server error. Try again.'},500);
async function body(req) {
  const raw=await req.text(); ensure(raw.length<=1048576,'Request too large',413);
  try {const b=JSON.parse(raw||'{}'); ensure(b && typeof b==='object' && !Array.isArray(b),'Invalid payload'); return b;} catch(e){if(e instanceof Problem)throw e;throw new Problem('Invalid JSON');}
}
function openRoom(r) {ensure(r,'Room not found',404);return r;}
function token(req){return req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]||'';}
function identity(r, t) {
  if(t && t===r.hostToken)return {kind:'host'};
  const p=t && r.players.find(p=>p.token===t);
  return p?{kind:'player',playerId:p.id}:{kind:'spectator'};
}
function getPlayer(r,pid){const p=r.players.find(p=>p.id===pid);ensure(p,'Player not found',404);return p;}
function getRole(r,rid){return r.roles.find(x=>x.id===rid)||null;}
function mark(r){r.revision++;r.updatedAt=Date.now();}
function append(r,text){r.log.unshift({id:id(),text,at:Date.now()});r.log=r.log.slice(0,40);}
function add(r,name,claimed=false){
  ensure(r.players.length<MAX_PLAYERS,'Town is full');
  name=clean(name,40);ensure(name,'Enter a name');
  ensure(!r.players.some(x=>x.name.toLowerCase()===name.toLowerCase()),'Name is already seated');
  const p={id:id(),name,alive:true,roleId:null,roleRevealed:false,tags:[],notes:'',message:'',token:claimed?secret():null,invite:claimed?null:secret()};
  r.players.push(p);append(r,name+' joined the town');return p;
}
function view(r,who) {
  const pub={code:r.code,title:r.title,revision:r.revision,phase:r.phase,round:r.round,joinOpen:r.joinOpen,
    players:r.players.map(({id,name,alive})=>({id,name,alive})), log:r.log, updatedAt:r.updatedAt};
  if(r.nomination){
    const v=r.nomination.votes;
    pub.nomination={id:r.nomination.id,nominator:r.nomination.nominator,target:r.nomination.target,open:r.nomination.open,
      yes:Object.values(v).filter(x=>x==='yes').length,no:Object.values(v).filter(x=>x==='no').length,
      ...(r.nomination.open?{}:{votes:v})};
  } else pub.nomination=null;
  if(who.kind==='host') {
    pub.players=r.players.map(({token, ...p})=>({...p,connected:!!token}));
    pub.roles=r.roles;
    pub.script=r.script||null;
    pub.nightChecks=r.nightChecks||{round:0,done:{}};pub.nightOrderSummary=r.nightOrderSummary||null;
    pub.nomination=r.nomination;
  } else if(who.kind==='player') {
    const p=getPlayer(r,who.playerId);
    const role=p.roleRevealed?getRole(r,p.roleId):null;
    pub.self={id:p.id,name:p.name,role:role?{id:role.id,name:role.name,group:role.group,description:role.description,icon:role.icon||''}:null,message:p.message,myVote:r.nomination?.votes[p.id]||null};
  }
  return {...pub,viewer:who.kind};
}
function fresh(code,title){
  return {code,title:clean(title,60)||'Malvidra Town',hostToken:secret(),revision:1,phase:'setup',round:0,joinOpen:true,
    players:[],roles:[],nomination:null,log:[],updatedAt:Date.now()};
}
function hostAction(r,b){
  const p=()=>getPlayer(r,b.playerId);
  switch(b.type){
    case 'add':add(r,b.name);break;
    case 'remove':{
      const x=p();r.players=r.players.filter(y=>y.id!==x.id);
      if(r.nomination){if(r.nomination.nominator===x.id||r.nomination.target===x.id)r.nomination=null;else delete r.nomination.votes[x.id];}
      append(r,x.name+' left the town');break;
    }
    case 'move':{
      const x=p(), i=r.players.indexOf(x), j=i+(b.delta===-1?-1:1);
      if(j>=0&&j<r.players.length)[r.players[i],r.players[j]]=[r.players[j],r.players[i]];break;
    }
    case 'rename':{
      const x=p(),name=clean(b.name,40);ensure(name,'Enter a name');ensure(!r.players.some(y=>y.id!==x.id&&y.name.toLowerCase()===name.toLowerCase()),'Name is already seated');x.name=name;break;
    }
    case 'alive':{const x=p();x.alive=!!b.alive;append(r,x.name+(x.alive?' returned to the town':' is now marked dead'));break;}
    case 'lock':r.joinOpen=!!b.open;break;
    case 'title':r.title=clean(b.title,60)||r.title;break;
    case 'phase':{
      ensure(['setup','night','day','ended'].includes(b.phase),'Invalid phase');
      if(b.phase==='night'&&r.phase!=='night'){r.round++;r.nightChecks={round:r.round,done:{}};}
      r.phase=b.phase;
      if(r.phase!=='day'&&r.nomination?.open)r.nomination.open=false;
      append(r,r.phase==='setup'?'Preparation':r.phase==='ended'?'Session ended':(r.phase==='night'?'Night ':'Day ')+Math.max(1,r.round));break;
    }
    case 'role-save':{
      const roleName=clean(b.name,50);ensure(roleName,'Role name required');
      const existing=b.roleId?getRole(r,b.roleId):null;ensure(!b.roleId||existing,'Role not found');
      ensure(!r.roles.some(x=>x.id!==existing?.id&&x.name.toLowerCase()===roleName.toLowerCase()),'Role name already exists');
      ensure(existing||r.roles.length<MAX_ROLES,'Role library full');
      const obj={id:existing?.id||id(),name:roleName,group:clean(b.group,35)||'Custom',description:clean(b.description,1800),nightOrder:Number.isFinite(Number(b.nightOrder))?Math.max(0,Math.min(999,Number(b.nightOrder))):0};
      if(existing?.unresolved)ensure(obj.description&&obj.group!=='Unresolved','Enter the role category and ability before resolving this ID');
      if(b.otherNight!==undefined)obj.otherNight=Math.max(0,Math.min(999,Number(b.otherNight)||0));
      if(b.nightReminder!==undefined)obj.nightReminder=clean(b.nightReminder,1800);
      if(b.otherNightReminder!==undefined)obj.otherNightReminder=clean(b.otherNightReminder,1800);
      if(b.roleReminders!==undefined)obj.roleReminders=clean(b.roleReminders,1050).split(',').map(t=>clean(t,35)).filter(Boolean).slice(0,30);
      if(b.icon!==undefined){
        ensure(b.icon===''||imageLink(b.icon),'Enter a direct HTTPS image URL');
        obj.icon=imageLink(b.icon);
      }
      if(existing)Object.assign(existing,obj,{unresolved:false});else r.roles.push(obj);break;
    }
    case 'role-import':{
      ensure(r.phase==='setup','Import scripts during setup only');
      const parsed=parseScript(b.script,b.catalog??null), next=r.roles.map(x=>({...x}));
      let added=0,resolved=0,skipped=0,enriched=0;
      for(const imported of parsed.roles){
        const existing=next.find(x=>x.sourceId===imported.sourceId);
        if(existing){
          if(existing.unresolved&&!imported.unresolved){
            ensure(!next.some(x=>x.id!==existing.id&&x.name.toLowerCase()===imported.name.toLowerCase()),'Role name already exists: '+imported.name);
            Object.assign(existing,imported);resolved++;
           }else if(!imported.unresolved){
            // Fill missing supplemental fields without overwriting Storyteller edits.
            let changed=false;
            for(const k of ['icon','nightReminder','otherNightReminder','nightOrder','otherNight']){
              if((existing[k]===undefined||existing[k]==='')&&imported[k]){existing[k]=imported[k];changed=true;}
            }
            for(const k of ['roleReminders','globalReminders'])if(!existing[k]?.length&&imported[k]?.length){existing[k]=imported[k];changed=true;}
            if(changed)enriched++;else skipped++;
          }else skipped++;
          continue;
        }
        const sameName=next.find(x=>x.name.toLowerCase()===imported.name.toLowerCase());
        if(sameName){skipped++;continue;}
        ensure(next.length<MAX_ROLES,'Role library full (200 entries)');
        next.push({...imported,id:id()});added++;
      }
      r.roles=next;
      r.script={name:parsed.name||r.script?.name||'Imported script',author:parsed.author||'',added,resolved,skipped,enriched,unresolved:next.filter(x=>x.unresolved).length};
      break;
    }
    case 'night-order-import':{
      ensure(r.phase==='setup','Update night order during setup');
      ensure(b.order&&typeof b.order==='object'&&!Array.isArray(b.order),'Night order must be a JSON object');
      const entries=[['firstNight','nightOrder'],['otherNight','otherNight']];
      const updates=[];
      let applied=0;
      for(const [field,prop] of entries){
        if(b.order[field]===undefined)continue;
        const list=b.order[field];ensure(Array.isArray(list)&&list.length<=501,'Invalid '+field+' order');
        const ids=list.map(x=>typeof x==='string'?clean(x,80).toLowerCase():clean(x?.id,80).toLowerCase());
        ensure(ids.every(Boolean)&&new Set(ids).size===ids.length,'Invalid or duplicate ID in '+field);
        const matched=r.roles.filter(role=>ids.includes(role.sourceId)).length;
        ensure(!ids.length||matched>0,'No matching role IDs for '+field);
        updates.push({prop,ids});
        applied+=matched;
      }
      ensure(entries.some(([field])=>Array.isArray(b.order[field])),'Provide firstNight or otherNight arrays');
      for(const {prop,ids} of updates)for(const role of r.roles){if(role.sourceId)role[prop]=ids.indexOf(role.sourceId)+1;}
      r.nightOrderSummary={applied};break;
    }
    case 'night-check':{
      ensure(r.phase==='night'&&r.round===b.round,'The active night has changed',409);
      const x=p();ensure(x.roleId&&getRole(r,x.roleId)&&!getRole(r,x.roleId).unresolved,'Assign a complete role first');
      ensure(x.roleId===b.roleId,'Seat role changed. Refresh the ledger',409);
      if(!r.nightChecks||r.nightChecks.round!==r.round)r.nightChecks={round:r.round,done:{}};
      if(b.done===true)r.nightChecks.done[x.id]=x.roleId;else delete r.nightChecks.done[x.id];
      break;
    }
    case 'role-delete':{
      ensure(getRole(r,b.roleId),'Role not found');r.roles=r.roles.filter(x=>x.id!==b.roleId);
      for(const x of r.players)if(x.roleId===b.roleId){x.roleId=null;x.roleRevealed=false;}break;
    }
    case 'role-assign':{
      ensure(!b.roleId||getRole(r,b.roleId),'Role not found');ensure(!b.roleId||!getRole(r,b.roleId).unresolved,'Resolve the role details before assigning');const x=p();x.roleId=b.roleId||null;x.roleRevealed=false;break;
    }
    case 'pool-assign':{
      ensure(r.phase==='setup','Assign a role pool during setup only');
      ensure(r.players.length>0,'Add player seats first');
      ensure(Array.isArray(b.seatIds)&&b.seatIds.length===r.players.length&&new Set(b.seatIds).size===r.players.length&&r.players.every(x=>b.seatIds.includes(x.id)),'Player seats changed. Review the pool and try again',409);
      ensure(Array.isArray(b.roleIds)&&b.roleIds.length===r.players.length,'Choose exactly one role per seat');
      const pool=b.roleIds.slice();
      ensure(pool.every(rid=>typeof rid==='string'&&getRole(r,rid)&&!getRole(r,rid).unresolved),'Pool contains an unavailable or unresolved role');
      ensure(b.allowDuplicates===true||new Set(pool).size===pool.length,'Duplicate roles are disabled');
      if(b.targets!==undefined){
        ensure(Array.isArray(b.targets)&&b.targets.length<=MAX_ROLES,'Invalid category targets');
        const groups=new Map();for(const rid of pool){const g=getRole(r,rid).group;groups.set(g,(groups.get(g)||0)+1);}
        const seen=new Set();
        for(const row of b.targets){
          ensure(row&&typeof row.group==='string'&&!seen.has(row.group)&&Number.isInteger(row.count)&&row.count>=0&&row.count<=r.players.length,'Invalid category target');
          seen.add(row.group);ensure((groups.get(row.group)||0)===row.count,'Selected roles do not match category targets');
        }
      }
      for(let i=pool.length-1;i>0;i--){const j=Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
      r.players.forEach((x,i)=>{x.roleId=pool[i];x.roleRevealed=false;});
      break;
    }
    case 'shuffle':{
      ensure(r.players.length>=2&&r.players.every(x=>x.roleId),'Assign one role per seat first');
      const pool=r.players.map(x=>x.roleId);
      for(let i=pool.length-1;i>0;i--){const j=Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
      r.players.forEach((x,i)=>{x.roleId=pool[i];x.roleRevealed=false;});break;
    }
    case 'reveal':{const x=p();ensure(x.roleId&&!getRole(r,x.roleId)?.unresolved,'Assign a complete role first');x.roleRevealed=!!b.reveal;break;}
    case 'reveal-all':for(const x of r.players)if(x.roleId)x.roleRevealed=!!b.reveal;break;
    case 'tag':{
      const x=p(),tag=clean(b.tag,35);ensure(tag,'Enter a reminder');
      if(x.tags.includes(tag))x.tags=x.tags.filter(t=>t!==tag);else{ensure(x.tags.length<18,'Too many reminders');x.tags.push(tag);}break;
    }
    case 'random-tag':{
      const tag=clean(b.tag,35);ensure(tag,'Choose a reminder');
      const eligible=r.players.filter(x=>x.alive&&x.tags.length<18);ensure(eligible.length,'No eligible living seats');
      for(const x of r.players)x.tags=x.tags.filter(t=>t!==tag);
      eligible[Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*eligible.length)].tags.push(tag);break;
    }
    case 'notes':p().notes=clean(b.notes,2400);break;
    case 'message':p().message=clean(b.message,1600);break;
    case 'invite-reset':{const x=p();x.token=null;x.invite=secret();break;}
    case 'nominate':{
      ensure(r.phase==='day','Start a day before nominations');ensure(!r.nomination?.open,'Close the active nomination first');
      const from=getPlayer(r,b.nominator),to=getPlayer(r,b.target);ensure(from.id!==to.id,'Choose different seats');
      // A generic vote record; the storyteller decides eligibility, thresholds and outcome.
      r.nomination={id:id(),nominator:from.id,target:to.id,open:true,votes:{}};
      append(r,from.name+' nominated '+to.name);break;
    }
    case 'vote-proxy':{
      ensure(r.nomination?.open,'No open vote');const x=p();ensure(['yes','no','clear'].includes(b.vote),'Invalid vote');
      if(b.vote==='clear')delete r.nomination.votes[x.id];else r.nomination.votes[x.id]=b.vote;break;
    }
    case 'vote-close':{
      ensure(r.nomination?.open,'No open vote');r.nomination.open=false;
      append(r,'Voting closed: '+Object.values(r.nomination.votes).filter(x=>x==='yes').length+' yes');break;
    }
    case 'vote-clear':r.nomination=null;break;
    case 'reset':{
      r.phase='setup';r.round=0;r.nomination=null;r.log=[];r.nightChecks={round:0,done:{}};
      for(const x of r.players)Object.assign(x,{alive:true,roleId:null,roleRevealed:false,tags:[],notes:'',message:''});append(r,'New session prepared');break;
    }
    default:throw new Problem('Unknown action');
  }
}
export class Room {
  constructor(state){this.state=state;}
  async fetch(req){
    try {
      const url=new URL(req.url),op=url.pathname.split('/').at(-1),method=req.method,t=token(req);
      const b=method==='POST'?await body(req):{};
      if(op==='state'&&method==='GET'){
        const r=openRoom(await this.state.storage.get('room'));
        return json(view(r,identity(r,t)));
      }
      ensure(method==='POST','Method not allowed',405);
      return await this.state.storage.transaction(async txn=>{
        let r=await txn.get('room');
        if(op==='init'){
          ensure(!r,'Room already exists',409);
          r=fresh(b.code,b.title);await txn.put('room',r);
          return json({code:r.code,token:r.hostToken,state:view(r,{kind:'host'})},201);
        }
        openRoom(r);
        if(op==='join'){
          let p;
          if(b.invite){
            p=r.players.find(x=>x.invite && x.invite===b.invite);ensure(p,'Invitation invalid or already used',403);
            p.token=secret();p.invite=null;
          }else{
            ensure(r.joinOpen,'This room is closed to new players',403);p=add(r,b.name,true);
          }
          mark(r);await txn.put('room',r);
          return json({code:r.code,token:p.token,state:view(r,{kind:'player',playerId:p.id})},201);
        }
        ensure(op==='action','Not found',404);
        const who=identity(r,t);
        ensure(who.kind!=='spectator','Session not authorized',403);
        if(who.kind==='host')hostAction(r,b);
        else {
          ensure(b.type==='vote','Only the storyteller can do that',403);
          ensure(r.nomination?.open,'No open vote');
          ensure(['yes','no','clear'].includes(b.vote),'Invalid vote');
          if(b.vote==='clear')delete r.nomination.votes[who.playerId];else r.nomination.votes[who.playerId]=b.vote;
        }
        mark(r);await txn.put('room',r);return json(view(r,who));
      });
    }catch(e){return fail(e);}
  }
}
export default {
  async fetch(req,env){
    try {
      const u=new URL(req.url);
      if(!u.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);
      if(u.pathname==='/api/rooms'&&req.method==='POST'){
        const b=await body(req);
        for(let i=0;i<4;i++){
          const c=code(),stub=env.ROOMS.get(env.ROOMS.idFromName(c));
          const res=await stub.fetch(new Request(new URL('/init',req.url),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:c,title:b.title})}));
          if(res.status!==409)return res;
        }
        throw new Problem('Could not create room',503);
      }
      const m=u.pathname.match(/^\/api\/rooms\/([A-Z2-9]{10})\/(state|join|action)$/);
      ensure(m,'Not found',404);
      ensure((m[2]==='state'&&req.method==='GET')||(m[2]!=='state'&&req.method==='POST'),'Method not allowed',405);
      return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
    }catch(e){return fail(e);}
  }
};
