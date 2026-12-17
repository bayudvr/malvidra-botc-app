import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{Room} from '../src/worker.js';

function setup(){
 class Storage {
  value; queue=Promise.resolve();
  async get(){return structuredClone(this.value)}
  async put(k,v){this.value=structuredClone(v)}
  transaction(fn){const next=this.queue.then(()=>fn(this));this.queue=next.catch(()=>{});return next}
 }
 const rooms=new Map();
 const env={ROOMS:{idFromName:x=>x,get(x){if(!rooms.has(x))rooms.set(x,new Room({storage:new Storage()}));return rooms.get(x)}},ASSETS:{fetch:()=>new Response('asset')}};
 async function req(path,method='GET',data,token){
  const res=await worker.fetch(new Request('https://grimoire.example/api/'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})}),env);
  return {status:res.status,data:await res.json()};
 }
 return {req};
}
test('separate host, player, spectator views; reveal only own role; private notes and invitation handling',async()=>{
 const {req}=setup(),created=await req('rooms','POST',{title:'Test town'});
 assert.equal(created.status,201);const {code,token}=created.data, prefix='rooms/'+code+'/';
 const join1=await req(prefix+'join','POST',{name:'A'}),join2=await req(prefix+'join','POST',{name:'B'});
 const host=()=>req(prefix+'state','GET',undefined,token);
 const act=(data)=>req(prefix+'action','POST',data,token);
 const [a,b]=(await host()).data.players;
 assert.equal((await req(prefix+'action','POST',{type:'notes',playerId:b.id,notes:'hack'},join1.data.token)).status,403);
 await act({type:'role-save',name:'Lantern',group:'Custom',description:'PRIVATE ROLE A',nightOrder:1});
 await act({type:'role-save',name:'Ash',group:'Custom',description:'PRIVATE ROLE B',nightOrder:2});
 const [r1,r2]=(await host()).data.roles;
 await act({type:'role-assign',playerId:a.id,roleId:r1.id});await act({type:'role-assign',playerId:b.id,roleId:r2.id});
 await act({type:'notes',playerId:a.id,notes:'SECRET NOTE'});
 await act({type:'tag',playerId:a.id,tag:'Red herring'});
 await act({type:'message',playerId:a.id,message:'PERSONAL MESSAGE'});
 let spectator=(await req(prefix+'state')).data;
 assert.equal(spectator.viewer,'spectator');assert.equal(spectator.roles,undefined);assert.equal(spectator.players[0].roleId,undefined);
 assert.ok(!JSON.stringify(spectator).includes('SECRET NOTE'));assert.ok(!JSON.stringify(spectator).includes('PRIVATE ROLE'));assert.ok(!JSON.stringify(spectator).includes('PERSONAL MESSAGE'));
 let one=(await req(prefix+'state','GET',undefined,join1.data.token)).data;
 assert.equal(one.self.role,null);
 await act({type:'reveal',playerId:a.id,reveal:true});await act({type:'reveal',playerId:b.id,reveal:true});
 one=(await req(prefix+'state','GET',undefined,join1.data.token)).data;
 assert.equal(one.self.role.name,'Lantern');assert.equal(one.self.message,'PERSONAL MESSAGE');assert.ok(!JSON.stringify(one).includes('PRIVATE ROLE B'));assert.ok(!JSON.stringify(one).includes('SECRET NOTE'));assert.ok(!JSON.stringify(one).includes('Red herring'));
 const two=(await req(prefix+'state','GET',undefined,join2.data.token)).data;assert.equal(two.self.role.name,'Ash');assert.ok(!JSON.stringify(two).includes('PERSONAL MESSAGE'));
 await act({type:'add',name:'C'});const c=(await host()).data.players[2];assert.ok(c.invite);
 await act({type:'lock',open:false});assert.equal((await req(prefix+'join','POST',{name:'D'})).status,403);
 const claim=await req(prefix+'join','POST',{invite:c.invite});assert.equal(claim.status,201);assert.equal(claim.data.state.self.name,'C');
 assert.equal((await req(prefix+'join','POST',{invite:c.invite})).status,403);
 assert.equal((await host()).data.players[2].invite,null);
 assert.ok(!(await host()).data.players.some(x=>x.token));
 await act({type:'invite-reset',playerId:c.id});
 assert.equal((await req(prefix+'state','GET',undefined,claim.data.token)).data.viewer,'spectator');
});
test('phase, voting, result, reset and room isolation',async()=>{
 const {req}=setup();const {code,token}=(await req('rooms','POST',{})).data;const prefix='rooms/'+code+'/';
 const join=await req(prefix+'join','POST',{name:'A'});const j2=await req(prefix+'join','POST',{name:'B'});
 const a=join.data.state.self.id,b=j2.data.state.self.id;
 const act=(data)=>req(prefix+'action','POST',data,token);
 assert.equal((await act({type:'nominate',nominator:a,target:b})).status,400);
 await act({type:'phase',phase:'night'});await act({type:'phase',phase:'day'});
 await act({type:'nominate',nominator:a,target:b});
 const votes=await Promise.all([req(prefix+'action','POST',{type:'vote',vote:'yes'},join.data.token),req(prefix+'action','POST',{type:'vote',vote:'no'},j2.data.token)]);
 assert.ok(votes.every(v=>v.status===200));
 let pub=(await req(prefix+'state')).data;assert.equal(pub.nomination.yes,1);assert.equal(pub.nomination.no,1);assert.equal(pub.nomination.votes,undefined);
 await act({type:'vote-close'});pub=(await req(prefix+'state')).data;assert.equal(pub.nomination.votes[a],'yes');
 assert.equal((await req(prefix+'action','POST',{type:'vote',vote:'yes'},join.data.token)).status,400);
 const other=(await req('rooms','POST',{})).data;assert.equal((await req('rooms/'+other.code+'/state','GET',undefined,token)).data.viewer,'spectator');
 await act({type:'reset'});const reset=(await req(prefix+'state','GET',undefined,token)).data;assert.equal(reset.phase,'setup');assert.equal(reset.round,0);assert.equal(reset.players.length,2);assert.equal(reset.nomination,null);
 assert.equal((await req(prefix+'init','POST',{})).status,404);
});
test('reject duplicate names, invalid room, unauthorized actions',async()=>{
 const {req}=setup();const {code}=(await req('rooms','POST',{})).data,p='rooms/'+code+'/';
 assert.equal((await req(p+'join','POST',{name:'A'})).status,201);
 assert.equal((await req(p+'join','POST',{name:'a'})).status,400);
 assert.equal((await req(p+'action','POST',{type:'reset'})).status,403);
 assert.equal((await req('rooms/AAAAAAAAAA/state')).status,404);
});

test('script import resolves user-provided catalog entries, preserves private instructions, and merges safely',async()=>{
 const {req}=setup(),{code,token}=(await req('rooms','POST',{})).data,p='rooms/'+code+'/';
 const player=(await req(p+'join','POST',{name:'Tester'})).data;
 const act=data=>req(p+'action','POST',data,token);
 const script=[{id:'_meta',name:'Malvidra test',firstNight:['dusk','lantern','ember'],otherNight:['ember']},{id:'lantern',name:'Lantern',team:'Custom',ability:'Original ability',firstNightReminder:'ST ONLY',reminders:['Marked']},'ember'];
 let imported=await act({type:'role-import',script});
 assert.equal(imported.status,200);
 assert.equal(imported.data.script.added,2);
 assert.equal(imported.data.script.unresolved,1);
 const [lantern,ember]=imported.data.roles;
 assert.equal(lantern.nightOrder,2);assert.equal(lantern.otherNight,0);
 assert.equal(ember.unresolved,true);
 assert.equal((await act({type:'role-assign',playerId:player.state.self.id,roleId:ember.id})).status,400);
 assert.equal((await req(p+'action','POST',{type:'role-import',script},player.token)).status,403);
 imported=await act({type:'role-import',script,catalog:[{id:'ember',name:'Ember',team:'Custom',ability:'Original second ability',otherNightReminder:'ST SECRET'}]});
 assert.equal(imported.status,200);assert.equal(imported.data.script.resolved,1);assert.equal(imported.data.roles.length,2);
 assert.equal(imported.data.roles[1].id,ember.id);assert.equal(imported.data.roles[1].otherNight,1);
 assert.equal(imported.data.roles[1].unresolved,false);
 assert.equal((await act({type:'role-import',script:['ember','ember']})).status,400);
 assert.equal((await act({type:'role-import',script:[{id:'incomplete',name:'Incomplete'}]})).status,400);
 await act({type:'role-assign',playerId:player.state.self.id,roleId:lantern.id});
 await act({type:'reveal',playerId:player.state.self.id,reveal:true});
 const playerView=(await req(p+'state','GET',undefined,player.token)).data;
 assert.equal(playerView.self.role.description,'Original ability');
 assert.equal(playerView.self.role.nightReminder,undefined);
 assert.equal(playerView.self.role.roleReminders,undefined);
 assert.equal(playerView.script,undefined);
 assert.equal((await req(p+'state')).data.roles,undefined);
 await act({type:'phase',phase:'night'});
 assert.equal((await act({type:'role-import',script})).status,400);
 await act({type:'reset'});
 assert.equal((await req(p+'state','GET',undefined,token)).data.roles.length,2);
});

test('role pool assigns exactly the selected distribution privately and rejects invalid pools',async()=>{
 const {req}=setup(),{code,token}=(await req('rooms','POST',{})).data,p='rooms/'+code+'/';
 const a=(await req(p+'join','POST',{name:'A'})).data,b=(await req(p+'join','POST',{name:'B'})).data;
 const act=data=>req(p+'action','POST',data,token);
 const s=await act({type:'role-import',script:[{id:'sun',name:'Sun',team:'Light',ability:'Original one'},{id:'moon',name:'Moon',team:'Shadow',ability:'Original two'},'pending']});
 const [sun,moon,pending]=s.data.roles,seatIds=s.data.players.map(x=>x.id);
 const payload={type:'pool-assign',roleIds:[sun.id,moon.id],seatIds,allowDuplicates:false,targets:[{group:'Light',count:1},{group:'Shadow',count:1}]};
 assert.equal((await req(p+'action','POST',payload,a.token)).status,403);
 assert.equal((await act({...payload,roleIds:[sun.id]})).status,400);
 assert.equal((await act({...payload,roleIds:[sun.id,pending.id]})).status,400);
 assert.equal((await act({...payload,roleIds:[sun.id,sun.id],targets:[]})).status,400);
 assert.equal((await act({...payload,targets:[{group:'Light',count:2}]})).status,400);
 assert.equal((await act({...payload,seatIds:[seatIds[0],'stale']})).status,409);
 const assigned=await act(payload);
 assert.equal(assigned.status,200);assert.deepEqual(assigned.data.players.map(x=>x.roleId).sort(),[sun.id,moon.id].sort());
 assert.ok(assigned.data.players.every(x=>!x.roleRevealed));
 assert.equal((await req(p+'state','GET',undefined,a.token)).data.self.role,null);
 assert.equal((await req(p+'state','GET',undefined,b.token)).data.self.role,null);
 await act({type:'reveal-all',reveal:true});
 assert.ok((await req(p+'state','GET',undefined,a.token)).data.self.role);
 const duplicates=await act({...payload,allowDuplicates:true,roleIds:[sun.id,sun.id],targets:[{group:'Light',count:2}]});
 assert.equal(duplicates.status,200);assert.ok(duplicates.data.players.every(x=>x.roleId===sun.id&&!x.roleRevealed));
 await act({type:'phase',phase:'night'});
 assert.equal((await act(payload)).status,400);
});

test('night checklist and order are private, reset on new nights, and reject stale actions',async()=>{
 const {req}=setup(),{code,token}=(await req('rooms','POST',{})).data,p='rooms/'+code+'/';
 const player=(await req(p+'join','POST',{name:'A'})).data,playerId=player.state.self.id;
 const act=data=>req(p+'action','POST',data,token),host=()=>req(p+'state','GET',undefined,token);
 const imp=await act({type:'role-import',script:[{id:'a',name:'Aurora',team:'Custom',ability:'Original',firstNightReminder:'First secret',otherNightReminder:'Later secret'},{id:'b',name:'Boreal',team:'Custom',ability:'Original second'}]});
 const [a,b]=imp.data.roles;
 assert.equal((await act({type:'night-order-import',order:{firstNight:['missing']}})).status,400);
 assert.equal((await act({type:'night-order-import',order:{firstNight:['a','a']}})).status,400);
 const ordered=await act({type:'night-order-import',order:{firstNight:['b','a'],otherNight:['a']}});
 assert.equal(ordered.status,200);assert.equal(ordered.data.roles[0].nightOrder,2);assert.equal(ordered.data.roles[0].otherNight,1);assert.equal(ordered.data.roles[1].otherNight,0);
 await act({type:'role-assign',playerId,roleId:a.id});
 await act({type:'reveal-all',reveal:true});
 const check={type:'night-check',playerId,roleId:a.id,round:1,done:true};
 assert.equal((await act(check)).status,409);
 await act({type:'phase',phase:'night'});
 assert.equal((await req(p+'action','POST',check,player.token)).status,403);
 assert.equal((await act({...check,roleId:b.id})).status,409);
 assert.equal((await act(check)).data.nightChecks.done[playerId],a.id);
 const pv=(await req(p+'state','GET',undefined,player.token)).data;
 assert.equal(pv.nightChecks,undefined);assert.equal(pv.nightOrderSummary,undefined);assert.equal(pv.self.role.nightReminder,undefined);
 assert.equal((await req(p+'state')).data.nightChecks,undefined);
 assert.equal((await act({...check,done:false})).data.nightChecks.done[playerId],undefined);
 await act(check);
 assert.equal((await act({type:'night-order-import',order:{firstNight:['a']}})).status,400);
 await act({type:'phase',phase:'day'});await act({type:'phase',phase:'night'});
 assert.deepEqual((await host()).data.nightChecks,{round:2,done:{}});
 assert.equal((await act(check)).status,409);
});

test('authorized image URLs import and enrich, remain private until reveal, and reject unsafe schemes',async()=>{
 const {req}=setup(),{code,token}=(await req('rooms','POST',{})).data,p='rooms/'+code+'/';
 const user=(await req(p+'join','POST',{name:'A'})).data,playerId=user.state.self.id;
 const act=data=>req(p+'action','POST',data,token);
 const role={id:'a',name:'Aurora',team:'Custom',ability:'Original'};
 let result=await act({type:'role-import',script:[role]});
 const id=result.data.roles[0].id;
 const icon='https://assets.example/aurora.png';
 result=await act({type:'role-import',script:[{...role,image:[icon],firstNightReminder:'Private instruction'}]});
 assert.equal(result.data.script.enriched,1);assert.equal(result.data.roles[0].icon,icon);
 assert.equal(result.data.roles[0].nightReminder,'Private instruction');
 assert.equal((await act({type:'role-save',roleId:id,name:'Aurora',icon:'javascript:alert(1)'})).status,400);
 assert.equal((await act({type:'role-save',roleId:id,name:'Aurora',icon:'http://assets.example/a.png'})).status,400);
 assert.equal((await act({type:'role-save',roleId:id,name:'Aurora',icon:'https://user:pass@assets.example/a.png'})).status,400);
 await act({type:'role-assign',playerId,roleId:id});
 assert.equal((await req(p+'state','GET',undefined,user.token)).data.self.role,null);
 await act({type:'reveal-all',reveal:true});
 assert.equal((await req(p+'state','GET',undefined,user.token)).data.self.role.icon,icon);
 assert.ok(!JSON.stringify((await req(p+'state')).data).includes(icon));
});
