const $=s=>document.querySelector(s),app=$('#app'),dialog=$('#dialog');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const e=esc, roomPattern=/^[A-Z2-9]{10}$/, getParams=()=>new URL(location.href);
let room='',session='',mode='home',state=null,selected='',tab='town',busy=false,online=true,polling=false;
let nightView='auto';
let poolDraft=[],poolTargets=new Map(),poolDuplicates=false,poolGroup='',poolQuery='',poolPending=null;
const roleMark=(r,cls='role-emblem')=>'<span class="'+cls+' original-emblem"><span class="emblem-fallback">'+e(initials(r?.name||'Role'))+'</span>'+(r?.icon?'<img src="'+e(r.icon)+'" alt="" referrerpolicy="no-referrer" loading="lazy">':'')+'</span>';
document.addEventListener('error',ev=>{if(ev.target instanceof HTMLImageElement&&ev.target.closest('.original-emblem'))ev.target.remove()},true);
const reminders=['Drunk','Poisoned','Red herring','Protected','Ability used','Reminder'];
const svgIcon=(name)=>({moon:'☾',sun:'☼',setup:'◇',ended:'✦'}[name]||'◇');
const phaseLabel=s=>s.phase==='setup'?'Preparing the town':s.phase==='ended'?'Session ended':(s.phase==='night'?'Night ':'Day ')+Math.max(1,s.round);
const me=()=>state?.viewer==='host',player=()=>state?.viewer==='player';
const codeLink=()=>location.origin+'/?room='+room;
const viewLink=()=>codeLink()+'&view=public';
const getToken=c=>{try{return localStorage.getItem('mg:session:'+c)||'';}catch{return ''}};
function storeToken(c,t){try{localStorage.setItem('mg:session:'+c,t);localStorage.setItem('mg:last',c)}catch{}}
function erase(c){try{localStorage.removeItem('mg:session:'+c)}catch{}}
function toast(msg,bad=false){const t=$('#toast');t.textContent=msg;t.className=bad?'show error':'show';clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.className='',3600)}
async function api(path,method='GET',data=null,auth=true){
 const res=await fetch('/api/'+path,{method,headers:{...(data!==null?{'Content-Type':'application/json'}:{}),...(auth&&session?{Authorization:'Bearer '+session}:{})},...(data!==null?{body:JSON.stringify(data)}:{})});
 const b=await res.json();if(!res.ok)throw new Error(b.error||'Request failed');return b;
}
function actionHTML(action,label,attrs='',className='button ghost'){
 return '<button type="button" class="'+className+'" data-action="'+action+'" '+attrs+'>'+label+'</button>';
}
function logo(){return '<a class="brand" href="/" aria-label="Malvidra Grimoire home"><img src="/icon.svg" alt=""><span><small>MALVIDRA</small><strong>Grimoire</strong></span></a>'}
function roleOf(p){return state.roles?.find(r=>r.id===p.roleId)}
function initials(name){return name.split(/\s+/).slice(0,2).map(x=>x[0]?.toUpperCase()).join('')}
function phasePill(){return '<span class="phase-pill '+e(state.phase)+'"><span>'+svgIcon(state.phase)+'</span> '+e(phaseLabel(state))+'</span>'}
function nav(){
 return '<header class="header">'+logo()+'<div class="header-room"><span class="room-title">'+e(state.title)+'</span><button class="code" data-action="copy-room" title="Copy join link">'+e(room)+' <span>⎘</span></button></div><div class="header-right"><span class="sync '+(online?'':'offline')+'"><i></i><span>'+(online?'Synced':'Reconnecting')+'</span></span>'+phasePill()+'<button class="icon-button" data-action="home" title="Home" aria-label="Home">⌂</button></div></header>';
}
function landing(){
 let last='';try{last=localStorage.getItem('mg:last')||''}catch{}
 app.innerHTML='<main class="landing"><div class="landing-header">'+logo()+'<span class="caption">Storyteller companion</span></div><div class="hero"><div class="hero-copy"><p class="eyebrow">THE TOWN AWAITS</p><h1>Every secret<br>has a <em>seat.</em></h1><p>Manage your table, keep private roles and reminders, and bring every player into the town from their phone.</p><div class="hero-seal"><div class="seal-eye"><img src="/icon.svg" alt=""></div><span>Private sessions · Shared town · Your own role library</span></div></div><div class="entry"><div class="entry-section"><h2>New town</h2><p>Open a private Storyteller grimoire.</p><form data-form="create"><label for="title">Town name</label><input id="title" name="title" placeholder="Malvidra Town" maxlength="60"><button class="button primary" type="submit">Create town <span>→</span></button></form></div><div class="entry-divider"><span>or join a session</span></div><form data-form="enter"><label for="code">Room code</label><input id="code" name="code" placeholder="ROOM CODE" maxlength="10" required autocomplete="off" class="code-input"><button class="button secondary" type="submit">Enter town <span>→</span></button></form>'+(roomPattern.test(last)?actionHTML('resume','Resume last room →','data-room="'+e(last)+'"','button ghost resume'):'')+'</div></div><footer class="landing-footer">Malvidra Grimoire is an independent, unofficial tabletop session companion.</footer></main>';
}
function roster(){
 return '<section class="panel roster"><div class="panel-heading"><div><span class="eyebrow">THE TOWN</span><h2>Seats <span class="muted count">'+state.players.length+'</span></h2></div>'+(me()?actionHTML('add-player','+','aria-label="Add player"','icon-button add'):'')+'</div><div class="roster-list">'+(state.players.length?state.players.map((p,i)=>{
 const r=me()?roleOf(p):null;
 return '<button class="seat-row '+(p.id===selected?'selected ':'')+(!p.alive?'dead':'')+'" data-action="select" data-id="'+p.id+'"><span class="seat-num">'+String(i+1).padStart(2,'0')+'</span><span class="roster-avatar">'+e(initials(p.name))+'</span><span class="seat-copy"><strong>'+e(p.name)+'</strong><small>'+e(r?.name||(p.alive?'Alive':'Dead'))+(me()&&p.tags.length?' · '+p.tags.length+' reminder(s)':'')+'</small></span><i class="alive-dot '+(!p.alive?'dead':'')+'"></i></button>';
 }).join(''):'<div class="empty small">No seats yet. '+(me()?'Add a player or share the join link.':'Waiting for players.')+'</div>')+'</div>'+(me()?'<div class="roster-footer"><button class="button secondary" data-action="copy-room">Invite players <span>⎘</span></button><button class="text-button" data-action="lock">'+(state.joinOpen?'Close public joining':'Open public joining')+'</button></div>':'')+'</section>';
}
function town(){
 const n=state.players.length,alive=state.players.filter(p=>p.alive).length;
 const nodes=state.players.map((p,i)=>{
  const ang=-Math.PI/2+2*Math.PI*i/n, x=50+37*Math.cos(ang),y=50+35*Math.sin(ang),r=me()?roleOf(p):null;
  return '<button class="town-seat '+(!p.alive?'dead ':'')+(p.id===selected?'selected ':'')+(state.self?.id===p.id?'your-seat ':'')+'" style="--x:'+x.toFixed(3)+'%;--y:'+y.toFixed(3)+'%" data-action="select" data-id="'+p.id+'"><span class="token"><span class="token-idx">'+(i+1)+'</span>'+(r?roleMark(r,'seat-emblem'):e(initials(p.name)))+(me()&&p.tags.length?'<small class="token-reminder">'+p.tags.length+'</small>':'')+'</span><strong>'+e(p.name)+'</strong>'+(r?'<small class="role-label">'+e(r.name)+'</small>':'')+'</button>';
 }).join('');
 return '<section class="panel town-panel"><div class="panel-heading"><div><span class="eyebrow">SEATING CHART</span><h2>Town circle</h2></div><span class="caption">'+alive+' alive / '+n+' seated</span></div><div class="town-map '+(n>12?'dense':'')+'"><div class="ring ring-outer"></div><div class="ring ring-inner"></div><div class="town-center"><span class="center-sigil">'+svgIcon(state.phase)+'</span><strong>'+e(phaseLabel(state))+'</strong><small>'+alive+' living</small></div>'+nodes+(!n?'<p class="town-empty">Invite your first player to begin.</p>':'')+'</div><div class="town-footer"><span><i class="legend-dot"></i> Alive</span><span><i class="legend-dot inactive"></i> Dead</span>'+(me()?'<span class="private-note">✦ Private storyteller view</span>':'<span class="private-note">Public seating only</span>')+'</div></section>';
}
function playerDetail(){
 const p=state.players.find(p=>p.id===selected);
 if(!p)return '<section class="panel detail"><div class="panel-heading"><h2>Seat details</h2></div><div class="empty">Select a seat to assign roles, reminders and private notes.</div></section>';
 const r=roleOf(p);
 return '<section class="panel detail"><div class="panel-heading"><div><span class="eyebrow">PRIVATE · STORYTELLER</span><h2>'+e(p.name)+'</h2></div><span class="status '+(p.alive?'alive':'dead')+'">'+(p.alive?'Alive':'Dead')+'</span></div><div class="detail-body"><div class="inline-row">'+actionHTML('alive',p.alive?'Mark dead':'Revive','data-id="'+p.id+'"')+actionHTML('rename','Rename','data-id="'+p.id+'"')+'</div><div class="section-label">Secret role</div><form data-form="assign" data-id="'+p.id+'"><select name="roleId" aria-label="Secret role"><option value="">Unassigned</option>'+state.roles.filter(x=>!x.unresolved).map(x=>'<option value="'+x.id+'" '+(p.roleId===x.id?'selected':'')+'>'+e(x.name)+' · '+e(x.group)+'</option>').join('')+'</select><button class="button secondary" type="submit">Assign</button></form>'+(r?'<div class="role-description">'+roleMark(r,'pool-emblem')+'<small>'+e(r.group)+'</small><strong>'+e(r.name)+'</strong><p>'+e(r.description||'No role description.')+'</p></div>':'<p class="caption sub">Add custom roles in the Role library.</p>')+actionHTML('reveal',p.roleRevealed?'Hide role from player':'Send / reveal role','data-id="'+p.id+'"','button '+(p.roleRevealed?'ghost':'primary'))+'<div class="section-label">Reminders <span class="caption">Private</span></div><div class="tags">'+[...new Set([...reminders,...(r?.roleReminders||[]),...(r?.globalReminders||[]),...p.tags])].map(t=>'<button class="tag '+(p.tags.includes(t)?'active':'')+'" data-action="tag" data-id="'+p.id+'" data-tag="'+e(t)+'">'+e(t)+'</button>').join('')+'</div><form data-form="tag" data-id="'+p.id+'" class="inline-form"><input name="tag" placeholder="Custom reminder" maxlength="35" required><button class="button secondary" type="submit">+</button></form><form data-form="notes" data-id="'+p.id+'"><label>Private notes</label><textarea name="notes" rows="3" maxlength="2400" placeholder="Only you can see this.">'+e(p.notes)+'</textarea><button class="button secondary" type="submit">Save notes</button></form><form data-form="message" data-id="'+p.id+'"><label>Message to player</label><textarea name="message" rows="2" maxlength="1600" placeholder="Visible only to this player.">'+e(p.message)+'</textarea><button class="button secondary" type="submit">Send message</button></form><div class="section-label">Seat management</div><div class="inline-row">'+actionHTML('move','← Seat','data-id="'+p.id+'" data-delta="-1"')+actionHTML('move','Seat →','data-id="'+p.id+'" data-delta="1"')+'</div>'+(!p.connected&&p.invite?actionHTML('copy-invite','Copy personal invite','data-id="'+p.id+'"','button secondary'):actionHTML('reset-invite','Reissue player invite','data-id="'+p.id+'"','button ghost'))+actionHTML('remove','Remove seat','data-id="'+p.id+'"','button danger-outline')+'</div></section>';
}
function myDetail(){
 if(player()){
  const x=state.self;
  return '<section class="panel detail player-detail"><div class="panel-heading"><div><span class="eyebrow">YOUR PRIVATE VIEW</span><h2>'+e(x.name)+'</h2></div><span class="status alive">Player</span></div><div class="detail-body">'+(x.role?'<div class="personal-role">'+roleMark(x.role,'personal-emblem')+'<span class="eyebrow">'+e(x.role.group)+'</span><h2>'+e(x.role.name)+'</h2><p>'+e(x.role.description||'No description provided.')+'</p></div>':'<div class="empty locked"><span>◇</span><strong>Awaiting your role</strong><p>The storyteller will reveal it privately here.</p></div>')+(x.message?'<div class="message"><span class="section-label">Storyteller message</span><p>'+e(x.message)+'</p></div>':'')+'<p class="caption">Your role and messages are private to you and the storyteller. External icon hosts may see image requests.</p></div></section>';
 }
 return '<section class="panel detail"><div class="panel-heading"><h2>'+ (mode==='public'?'Spectator view':'Join this town')+'</h2></div><div class="detail-body">'+(mode==='public'?'<p class="caption">Only public seats, phase and votes appear here. Safe to capture in OBS.</p>':state.joinOpen||new URLSearchParams(location.hash.slice(1)).get('invite')?'<form data-form="join"><label>Your player name</label><input name="name" maxlength="40" placeholder="Name" '+(new URLSearchParams(location.hash.slice(1)).has('invite')?'':'required')+'><button class="button primary" type="submit">Take a seat</button></form><p class="caption">Your role will arrive here once the storyteller assigns it.</p>':'<p class="caption">The storyteller has closed new seats. Ask for a personal invite.</p>')+'</div></section>';
}
function vote(){
 let n=state.nomination;
 if(!n&&!me())return '';
 const by=id=>state.players.find(p=>p.id===id)?.name||'Seat';
 let h='<section class="panel vote-panel"><div class="panel-heading"><div><span class="eyebrow">PUBLIC</span><h2>Nomination & vote</h2></div>'+(n?'<span class="status '+(n.open?'alive':'dead')+'">'+(n.open?'Open':'Closed')+'</span>':'')+'</div><div class="vote-body">';
 if(n){
  const yes=me()?Object.values(n.votes).filter(x=>x==='yes').length:n.yes;
  const no=me()?Object.values(n.votes).filter(x=>x==='no').length:n.no;
  h+='<div class="vote-target"><strong>'+e(by(n.nominator))+'</strong> nominated <strong>'+e(by(n.target))+'</strong></div><div class="vote-count"><div><b>'+yes+'</b><span>Yes</span></div><div><b>'+no+'</b><span>No</span></div><div><b>'+Math.max(0,state.players.length-yes-no)+'</b><span>Pending</span></div></div>';
  if(n.open&&player())h+='<div class="inline-row">'+actionHTML('vote','Yes','data-vote="yes"','button '+(state.self.myVote==='yes'?'primary':'secondary'))+actionHTML('vote','No','data-vote="no"','button '+(state.self.myVote==='no'?'primary':'secondary'))+actionHTML('vote','Clear','data-vote="clear"')+'</div>';
  if(n.open&&me())h+='<form data-form="proxy" class="inline-form"><select name="playerId" aria-label="Player">'+state.players.map(p=>'<option value="'+p.id+'">'+e(p.name+' '+(n.votes[p.id]?'('+n.votes[p.id]+')':''))+'</option>').join('')+'</select><select name="vote" aria-label="Vote"><option value="yes">Yes</option><option value="no">No</option><option value="clear">Clear</option></select><button class="button secondary" type="submit">Record</button></form>'+actionHTML('close-vote','Close vote','','button primary');
  if(!n.open&&me())h+=actionHTML('clear-vote','Clear nomination','','button ghost');
 }else if(me()){
  const options=state.players.map(p=>'<option value="'+p.id+'">'+e(p.name)+'</option>').join('');
  h+=state.players.length>=2?'<form data-form="nominate"><label>Nominator</label><select name="nominator" required>'+options+'</select><label>Nominee</label><select name="target" required>'+options+'</select><button class="button secondary" type="submit" '+(state.phase==='day'?'':'disabled')+'>Open nomination</button></form><p class="caption">Storyteller determines eligibility and outcome.</p>':'<p class="caption">Add two or more seats to start nominations.</p>';
 }
 return h+'</div></section>';
}
function roleLibrary(){
 const pending=state.roles.filter(r=>r.unresolved).length;
 return '<div class="workspace-content"><section class="panel library-panel"><div class="panel-heading"><div><span class="eyebrow">YOUR CUSTOM SCRIPT</span><h2>Role library <span class="count muted">'+state.roles.length+'</span></h2></div><div class="library-actions">'+actionHTML('pool-open','Build role pool','','button secondary')+actionHTML('script-import','Import JSON','','button secondary')+actionHTML('role-new','+ Add role','','button primary')+(state.roles.length?actionHTML('script-export','Export JSON','','button ghost'):'')+'</div></div><div class="library-body">'+(state.script?'<div class="import-status"><strong>'+e(state.script.name)+'</strong><span class="caption">'+(state.script.author?e(state.script.author)+' · ':'')+state.roles.length+' roles in library</span></div>':'')+(pending?'<div class="import-warning"><strong>'+pending+' unresolved role ID(s)</strong><p>These identifiers need their user-provided role definitions. Import the script again with a complete catalog, or edit the pending cards manually. Pending roles cannot be assigned.</p></div>':'')+'<div class="role-grid">'+(state.roles.length?state.roles.map(r=>'<article class="role-card '+(r.unresolved?'unresolved':'')+'"><div class="role-card-head">'+roleMark(r)+'<span class="caption">'+e(r.group)+'</span></div><h3>'+e(r.name)+'</h3><p>'+e(r.unresolved?'Role definition missing.':r.description||'No description')+'</p><div class="role-card-foot"><span class="caption">'+(r.unresolved?'Needs details':'First '+(r.nightOrder||'—')+' · Later '+(r.otherNight??r.nightOrder??'—'))+'</span><button data-action="role-edit" data-id="'+e(r.id)+'" class="text-button">'+(r.unresolved?'Resolve':'Edit')+'</button></div></article>').join(''):'<div class="empty"><strong>Your library is empty.</strong><p>Import a JSON script or add custom role cards manually.</p></div>')+'</div></div></section></div>';
}
function readyPoolRoles(){return state.roles.filter(r=>!r.unresolved)}
function poolGroups(){return [...new Set(readyPoolRoles().map(r=>r.group))].sort((a,b)=>a.localeCompare(b))}
function poolCount(id){return poolDraft.filter(x=>x===id).length}
function poolGroupCount(group){return poolDraft.filter(id=>state.roles.find(r=>r.id===id)?.group===group).length}
function poolMatches(){return [...poolTargets].every(([group,count])=>poolGroupCount(group)===count)}
function poolRoleRows(){
 const query=poolQuery.toLowerCase().trim();
 const roles=readyPoolRoles().filter(r=>(!poolGroup||r.group===poolGroup)&&(!query||(r.name+' '+r.group).toLowerCase().includes(query))).sort((a,b)=>a.group.localeCompare(b.group)||a.name.localeCompare(b.name));
 return roles.length?roles.map(r=>{
  const count=poolCount(r.id),full=poolDraft.length>=state.players.length,disabled=full||(!poolDuplicates&&count>0);
  return '<div class="pool-card '+(count?'picked':'')+'"><div class="pool-card-info">'+roleMark(r,'pool-emblem')+'<small>'+e(r.group)+'</small><strong>'+e(r.name)+'</strong><p>'+e(r.description||'No description')+'</p></div><div class="pool-stepper">'+actionHTML('pool-less','−','data-id="'+e(r.id)+'" aria-label="Remove '+e(r.name)+'" '+(!count?'disabled':''),'icon-button')+'<b>'+count+'</b>'+actionHTML('pool-more','+','data-id="'+e(r.id)+'" aria-label="Select '+e(r.name)+'" '+(disabled?'disabled':''),'icon-button')+'</div></div>';
 }).join(''):'<div class="empty">No matching complete roles. Import or resolve role definitions in the Role library.</div>';
}
function rolePool(){
 const n=state.players.length, groups=poolGroups(),ready=readyPoolRoles(),pending=state.roles.length-ready.length;
 poolDraft=poolDraft.filter(rid=>ready.some(r=>r.id===rid));
 for(const g of poolTargets.keys())if(!groups.includes(g))poolTargets.delete(g);
 const valid=state.phase==='setup'&&n>0&&poolDraft.length===n&&poolMatches(),fullTargets=poolTargets.size>0&&[...poolTargets.values()].reduce((a,b)=>a+b,0)===n;
 return '<div class="workspace-content"><section class="panel pool-panel"><div class="panel-heading"><div><h2>Build role pool</h2><p class="caption">Choose roles for the '+n+' seated players. Assignments stay hidden until you reveal them.</p></div><div class="pool-total"><strong>'+poolDraft.length+' / '+n+'</strong><span>SELECTED</span></div></div><div class="pool-workspace"><aside class="pool-summary"><h3>Composition</h3><p class="caption">Set optional category targets for your custom session.</p>'+groups.map(g=>'<div class="pool-category"><div><strong>'+e(g)+'</strong><small>'+poolGroupCount(g)+' selected</small></div><input class="pool-target" data-group="'+e(g)+'" type="number" min="0" max="'+n+'" placeholder="—" aria-label="'+e(g)+' target" value="'+(poolTargets.has(g)?poolTargets.get(g):'')+'"></div>').join('')+'<div class="pool-summary-actions">'+actionHTML('pool-auto','Fill from targets',(fullTargets&&state.phase==='setup'?'':'disabled'),'button secondary')+actionHTML('pool-clear-targets','Clear targets','','button ghost')+'</div><label class="pool-check"><input type="checkbox" id="pool-duplicates" '+(poolDuplicates?'checked':'')+'> Allow duplicate roles</label><p class="caption">'+(pending?pending+' unresolved role IDs are excluded. ':'')+'Targets are assigned by the Storyteller, not calculated from a specific game.</p></aside><div class="pool-main"><div class="pool-filter"><input id="pool-search" placeholder="Search roles…" aria-label="Search roles" value="'+e(poolQuery)+'"><select id="pool-group" aria-label="Filter category"><option value="">All categories</option>'+groups.map(g=>'<option value="'+e(g)+'" '+(poolGroup===g?'selected':'')+'>'+e(g)+'</option>').join('')+'</select></div><div class="pool-list" id="pool-list">'+poolRoleRows()+'</div></div></div><div class="pool-footer"><div><strong>'+poolDraft.length+' selected · '+Math.max(0,n-poolDraft.length)+' remaining</strong><p class="caption">'+(state.phase!=='setup'?'Return to setup before assigning.':!poolMatches()?'Selected roles do not yet match your category targets.':poolDraft.length>n?'Remove extra selections.':'Ready when every seat has a role.')+'</p></div><div class="pool-footer-actions">'+actionHTML('pool-current','Load current','','button ghost')+actionHTML('pool-clear','Clear pool','','button ghost')+actionHTML('pool-assign','Assign '+n+' randomly',valid?'':'disabled','button primary')+'</div></div></section></div>';
}
function poolFill(){
 const n=state.players.length,roles=readyPoolRoles(),total=[...poolTargets.values()].reduce((a,b)=>a+b,0);
 if(total!==n||n===0)throw new Error('Category targets must total the number of seats');
 const next=[];
 for(const [group,count] of poolTargets){
  const available=roles.filter(r=>r.group===group).map(r=>r.id);
  if(count&&(!available.length||(!poolDuplicates&&count>available.length)))throw new Error('Not enough distinct roles in '+group);
  for(let i=0;i<count;i++){
   const index=Math.floor(crypto.getRandomValues(new Uint32Array(1))[0]/4294967296*available.length);
   next.push(available[index]);if(!poolDuplicates)available.splice(index,1);
  }
 }
 poolDraft=next;render();
}
function beginPoolAssignment(){
 if(state.phase!=='setup'||!state.players.length||poolDraft.length!==state.players.length||!poolMatches())throw new Error('Complete the pool and category targets first');
 poolPending={type:'pool-assign',roleIds:[...poolDraft],seatIds:state.players.map(p=>p.id),allowDuplicates:poolDuplicates,targets:[...poolTargets].map(([group,count])=>({group,count}))};
 confirmAction('Assign roles randomly?','This replaces current role assignments for all '+state.players.length+' seats. Roles remain private until you choose to reveal them.','pool-confirm');
}
function showImport(){
 modal('Import role script','<form data-form="script-import"><p class="caption">Upload or paste a script JSON array. Full role records are ready to assign; ID-only entries need a matching catalog or manual details. Import merges into your library without deleting or overwriting complete roles.</p><label for="script-file">Script JSON file</label><input id="script-file" name="scriptFile" type="file" accept=".json,application/json"><label for="script-text">Or paste script JSON</label><textarea id="script-text" name="scriptText" rows="5" placeholder="[ ... ]"></textarea><label for="catalog-file">Role catalog JSON (optional)</label><input id="catalog-file" name="catalogFile" type="file" accept=".json,application/json"><label for="catalog-text">Or paste catalog JSON</label><textarea id="catalog-text" name="catalogText" rows="3" placeholder="[ ... ]"></textarea><p class="caption">Use definitions you own or are allowed to use. Only roles referenced by the script are imported. Direct HTTPS links in icon, imageUrl or image fields are displayed by the browser. No catalog is fetched by the server.</p><button class="button primary" type="submit">Import roles</button></form>');
}
async function readJSONInput(form,fileName,textName,required=false){
 const input=form.elements[fileName],file=input.files?.[0],value=form.elements[textName].value.trim();
 if(!file&&!value){if(required)throw new Error('Choose a JSON file or paste JSON');return null}
 if(file&&value)throw new Error('Choose a file OR paste JSON, not both');
 if(file&&file.size>1048576)throw new Error('JSON file exceeds 1 MB');
 try{return JSON.parse(file?await file.text():value)}catch{throw new Error('Invalid JSON in '+(fileName==='scriptFile'?'script':fileName==='orderFile'?'night order':'catalog'))}
}
function exportScript(){
 const used=new Set();
 const rows=state.roles.map(r=>{
  let id=r.sourceId||r.name.toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,40)||'role';
  let counter=2,base=id;while(used.has(id))id=base+counter++;used.add(id);
  if(r.unresolved)return id;
  return {id,name:r.name,group:r.group,description:r.description,firstNight:r.nightOrder||0,otherNight:r.otherNight??r.nightOrder??0,firstNightReminder:r.nightReminder||'',otherNightReminder:r.otherNightReminder||'',reminders:r.roleReminders||[],remindersGlobal:r.globalReminders||[],icon:r.icon||''};
 });
 const data=[{id:'_meta',name:state.script?.name||state.title,author:state.script?.author||''},...rows];
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='malvidra-script.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function nightLedger(){
 const activeLater=state.round>1,later=nightView==='auto'?activeLater:nightView==='later',live=state.phase==='night'&&later===activeLater;
 const getOrder=r=>later?(r.otherNight??r.nightOrder??0):(r.nightOrder||0);
 const getReminder=r=>later?r.otherNightReminder:r.nightReminder;
 const rows=state.players.filter(p=>p.roleId).map(p=>({p,r:roleOf(p)})).filter(x=>x.r&&!x.r.unresolved).sort((a,b)=>(getOrder(a.r)||9999)-(getOrder(b.r)||9999));
 const scheduled=rows.filter(x=>getOrder(x.r)>0),manual=rows.filter(x=>!getOrder(x.r)&&getReminder(x.r)),none=rows.filter(x=>!getOrder(x.r)&&!getReminder(x.r));
 const checked=({p,r})=>live&&state.nightChecks?.round===state.round&&state.nightChecks.done?.[p.id]===r.id;
 const queue=[...scheduled,...manual],done=queue.filter(checked).length;
 const card=({p,r})=>'<article class="wake-card '+(checked({p,r})?'complete':'')+'"><div class="wake-order"><span>'+(getOrder(r)||'—')+'</span>'+roleMark(r,'wake-emblem')+'</div><div class="wake-card-info"><div class="wake-title"><strong>'+e(r.name)+'</strong><span class="caption">'+e(p.name)+(p.alive?'':' · Dead')+'</span></div>'+(getReminder(r)?'<p class="wake-instruction">'+e(getReminder(r))+'</p>':'<p class="caption">No instruction provided.</p>')+(r.description?'<details><summary>Role ability</summary><p>'+e(r.description)+'</p></details>':'')+(p.tags.length?'<div class="wake-reminders">'+p.tags.map(t=>'<span class="tag active">'+e(t)+'</span>').join('')+'</div>':'')+'</div><div class="wake-actions">'+actionHTML('select','Open seat','data-id="'+e(p.id)+'"','button ghost')+(live?actionHTML('night-check',checked({p,r})?'✓ Done':'Mark done','data-id="'+e(p.id)+'" data-role="'+e(r.id)+'" data-done="'+(!checked({p,r})?'yes':'no')+'"','button '+(checked({p,r})?'secondary':'primary')):'')+'</div></article>';
 return '<div class="workspace-content"><section class="panel night-panel"><div class="panel-heading"><div><h2>Night planner</h2><p class="caption">Private Storyteller checklist</p></div><div class="library-actions">'+actionHTML('night-import','Import night order',state.phase==='setup'?'':'disabled','button secondary')+actionHTML('tab','Role library','data-tab="roles"','button ghost')+'</div></div><div class="library-body"><div class="night-selector">'+actionHTML('night-view','First Night','data-mode="first"','tab '+(!later?'active':''))+actionHTML('night-view','Later Nights','data-mode="later"','tab '+(later?'active':''))+'<span class="caption">'+(live?'Active night · '+done+' / '+queue.length+' done':'Preview · '+(later?'later night':'first night'))+'</span></div>'+(live?'<div class="night-progress"><span style="width:'+(queue.length?100*done/queue.length:0)+'%"></span></div>':'')+(scheduled.length?'<h3>Scheduled wake order</h3>'+scheduled.map(card).join(''):'<div class="empty small">No ordered roles for this night. Set night order in Role Library or import your own order JSON.</div>')+(manual.length?'<h3>Manual order</h3><p class="caption">These assigned roles have an instruction but no numerical wake order.</p>'+manual.map(card).join(''):'')+(none.length?'<details class="no-wake"><summary>'+none.length+' assigned role(s) without a wake instruction or order</summary>'+none.map(({p,r})=>'<p>'+e(p.name)+' · '+e(r.name)+'</p>').join('')+'</details>':'')+'</div></section></div>';
}
function showNightImport(){
 modal('Import night order','<form data-form="night-order-import"><p class="caption">Import an authorized JSON object containing firstNight and/or otherNight arrays of role IDs. It updates the order for imported role references during setup. Unlisted entries are marked as having no order for that phase.</p><label for="night-order-file">Night order JSON file</label><input id="night-order-file" name="orderFile" type="file" accept=".json,application/json"><label for="night-order-text">Or paste JSON</label><textarea id="night-order-text" name="orderText" rows="5" placeholder="Paste order JSON here"></textarea><button class="button primary" type="submit">Apply night order</button></form>');
}
function logView(){return '<div class="workspace-content"><section class="panel library-panel"><div class="panel-heading"><div><span class="eyebrow">PUBLIC ACTIVITY</span><h2>Session log</h2></div></div><div class="library-body">'+(state.log.length?state.log.map(x=>'<div class="log-row"><span class="log-dot"></span><span>'+e(x.text)+'</span><time>'+e(new Date(x.at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}))+'</time></div>').join(''):'<div class="empty">No activity yet.</div>')+'</div></section></div>'}
function hostControls(){
 return '<div class="toolbar"><div class="tabs">'+[['town','Town'],['roles','Role library'],['pool','Role pool'],['night','Night ledger'],['log','Session log']].map(([k,v])=>'<button class="tab '+(tab===k?'active':'')+'" data-action="tab" data-tab="'+k+'">'+v+'</button>').join('')+'</div><div class="toolbar-actions"><button class="button ghost" data-action="copy-public">OBS view ⎘</button><button class="button ghost" data-action="tools">Session tools ···</button>'+actionHTML('phase',state.phase==='night'?'Begin day ☼':'Begin night ☾','data-phase="'+(state.phase==='night'?'day':'night')+'"','button primary')+'</div></div>';
}
function render(){
 if(!state){landing();return;}
 if(!state.players.some(p=>p.id===selected))selected=state.self?.id||state.players[0]?.id||'';
 const host=me(),main=tab==='roles'&&host?roleLibrary():tab==='pool'&&host?rolePool():tab==='night'&&host?nightLedger():tab==='log'?logView():null;
 app.innerHTML=nav()+(host?hostControls():'<div class="toolbar public-toolbar"><div class="tabs"><button class="tab '+(tab==='town'?'active':'')+'" data-action="tab" data-tab="town">Town</button><button class="tab '+(tab==='log'?'active':'')+'" data-action="tab" data-tab="log">Session log</button></div><span class="caption">'+(player()?'Private player session':'Spectator')+'</span></div>')+(main||'<main class="workspace '+(mode==='public'?'obs-view':'')+'">'+roster()+'<div class="main-column">'+town()+vote()+'</div>'+(host?playerDetail():myDetail())+'</main>')+'<footer class="room-footer">MALVIDRA · Independent companion, not affiliated with the original game publisher.</footer>';
}
function modal(title,body){dialog.innerHTML='<div class="modal-head"><h2>'+e(title)+'</h2><button class="icon-button" data-action="close-dialog" aria-label="Close">×</button></div><div class="modal-body">'+body+'</div>';dialog.showModal();}
function showForm(kind,p){
 if(kind==='role')modal(p?'Edit role':'Add role','<form data-form="role" data-id="'+(p?.id||'')+'"><label>Role name</label><input name="name" value="'+e(p?.name||'')+'" required maxlength="50"><label>Category / team</label><input name="group" value="'+e(p?.unresolved?'':p?.group||'')+'" placeholder="Your custom category" maxlength="35"><label>Private description</label><textarea name="description" rows="5" maxlength="1800">'+e(p?.description||'')+'</textarea><label>First night order (0 = none)</label><input name="nightOrder" type="number" min="0" max="999" value="'+(p?.nightOrder||0)+'"><label>Later night order (0 = none)</label><input name="otherNight" type="number" min="0" max="999" value="'+(p?.otherNight??p?.nightOrder??0)+'"><label>First night instruction (Storyteller only)</label><textarea name="nightReminder" rows="2" maxlength="1800">'+e(p?.nightReminder||'')+'</textarea><label>Later night instruction (Storyteller only)</label><textarea name="otherNightReminder" rows="2" maxlength="1800">'+e(p?.otherNightReminder||'')+'</textarea><label>Role reminders (comma-separated)</label><input name="roleReminders" maxlength="1050" value="'+e((p?.roleReminders||[]).join(', '))+'"><label>Icon URL (optional)</label>'+(p?.icon?roleMark(p,'wake-emblem'):'')+'<input name="icon" type="url" placeholder="https://your-cdn.example/icon.png" maxlength="2048" value="'+e(p?.icon||'')+'"><p class="caption">Use a direct HTTPS image link you have permission to display. External hosts may see requests for the icon. Leave blank for a Malvidra monogram.</p><button class="button primary" type="submit">Save role</button>'+(p?actionHTML('role-delete','Delete role','data-id="'+p.id+'"','button danger-outline'):'')+'</form>');
 else modal(kind==='add'?'Add a seat':'Rename seat','<form data-form="'+kind+'" data-id="'+(p?.id||'')+'"><label>Player name</label><input name="name" required maxlength="40" value="'+e(p?.name||'')+'" placeholder="Player name"><button class="button primary" type="submit">'+(kind==='add'?'Add player':'Save name')+'</button></form>');
}
function confirmAction(title,description,action,attrs=''){modal(title,'<p>'+e(description)+'</p><div class="inline-row">'+actionHTML('close-dialog','Cancel')+actionHTML(action,'Confirm',attrs,'button danger')+'</div>')}
async function enter(c,view=''){
 c=c.trim().toUpperCase();if(!roomPattern.test(c))throw new Error('Enter a valid 10-character room code');
 poolDraft=[];poolTargets=new Map();poolDuplicates=false;poolGroup='';poolQuery='';poolPending=null;nightView='auto';room=c;mode=view==='public'?'public':'room';session=mode==='public'?'':getToken(c);tab='town';
 const recovery=mode==='public'?'':new URLSearchParams(location.hash.slice(1)).get('host');if(/^[a-f0-9]{64}$/.test(recovery||''))session=recovery;
 const u=new URL(location.href);u.searchParams.set('room',c);if(view==='public')u.searchParams.set('view','public');else u.searchParams.delete('view');history.replaceState({},'',u);
 state=await api('rooms/'+room+'/state');
 if(recovery){if(state.viewer==='host')storeToken(room,session);const safe=new URL(location.href);safe.hash='';history.replaceState({},'',safe);}
 if(session&&state.viewer==='spectator'){erase(room);session='';}
 if(!session&&mode!=='public')try{localStorage.setItem('mg:last',room)}catch{}
 render();
}
async function act(payload){
 if(busy)return;busy=true;
 try{state=await api('rooms/'+room+'/action','POST',payload);online=true;render();}
 catch(err){toast(err.message,true);throw err;}finally{busy=false;}
}
async function copy(str){try{await navigator.clipboard.writeText(str);toast('Copied to clipboard')}catch{modal('Copy link','<input readonly value="'+e(str)+'">')}}
function find(id){return state.players.find(p=>p.id===id)}
document.addEventListener('click',async ev=>{
 const b=ev.target.closest('[data-action]');if(!b)return;
 const a=b.dataset.action,pid=b.dataset.id;
 try{
  if(a==='home'){location.href='/';return}
  if(a==='resume')return await enter(b.dataset.room);
  if(a==='close-dialog'){dialog.close();return}
  if(a==='select'){selected=pid;tab='town';render();return}
  if(a==='tab'){tab=b.dataset.tab;render();return}
  if(a==='copy-room')return await copy(codeLink());
  if(a==='copy-public')return await copy(viewLink());
  if(a==='copy-recovery'&&me())return await copy(codeLink()+'#host='+session);
  if(a==='copy-invite')return await copy(codeLink()+'#invite='+find(pid).invite);
  if(a==='add-player')return showForm('add');
  if(a==='rename')return showForm('rename',find(pid));
  if(a==='night-view'){nightView=b.dataset.mode;render();return}
  if(a==='night-import')return showNightImport();
  if(a==='night-check'){await act({type:'night-check',playerId:pid,roleId:b.dataset.role,round:state.round,done:b.dataset.done==='yes'});return}
  if(a==='pool-open'){tab='pool';render();return}
  if(a==='pool-more'){if(poolDraft.length<state.players.length&&(poolDuplicates||!poolCount(pid))&&readyPoolRoles().some(r=>r.id===pid))poolDraft.push(pid);render();return}
  if(a==='pool-less'){const index=poolDraft.indexOf(pid);if(index>=0)poolDraft.splice(index,1);render();return}
  if(a==='pool-clear'){poolDraft=[];render();return}
  if(a==='pool-clear-targets'){poolTargets.clear();render();return}
  if(a==='pool-current'){poolDraft=state.players.map(p=>p.roleId).filter(rid=>readyPoolRoles().some(r=>r.id===rid));poolDuplicates=new Set(poolDraft).size!==poolDraft.length;render();return}
  if(a==='pool-auto'){poolFill();return}
  if(a==='pool-assign'){beginPoolAssignment();return}
  if(a==='pool-confirm'){if(!poolPending)return;const payload=poolPending;poolPending=null;await act(payload);if(dialog.open)dialog.close();tab='town';render();toast('Roles assigned privately');return}
  if(a==='script-import')return showImport();
  if(a==='script-export')return exportScript();
  if(a==='role-new')return showForm('role');
  if(a==='role-edit')return showForm('role',state.roles.find(r=>r.id===pid));
  if(a==='remove')return confirmAction('Remove seat?','This removes the player and their private role assignment.','remove-confirm','data-id="'+pid+'"');
  if(a==='reset-invite')return confirmAction('Reissue invite?','The current player session will stop working.','invite-confirm','data-id="'+pid+'"');
  if(a==='role-delete')return confirmAction('Delete role?','Assigned copies of this role will become unassigned.','role-delete-confirm','data-id="'+pid+'"');
  if(a==='tools')return modal('Session tools','<div class="tool-list">'+actionHTML('shuffle','Shuffle assigned roles','','button secondary')+actionHTML('reveal-all','Reveal all assigned roles','','button secondary')+actionHTML('hide-all','Hide all player roles','','button ghost')+actionHTML('random-reminder','Random reminder','','button secondary')+actionHTML('copy-recovery','Copy PRIVATE host recovery link','','button ghost')+actionHTML('end-session','End session','','button ghost')+actionHTML('reset','Reset game','','button danger-outline')+'</div><p class="caption">Keep your host recovery link secret. Reset keeps seats and custom role library; clears secret assignments, reminders, notes and votes.</p>');
  if(a==='shuffle')return confirmAction('Shuffle roles?','Shuffles the already assigned roles and hides every assignment again.','shuffle-confirm');
  if(a==='reveal-all')return confirmAction('Reveal all roles?','Each player will receive only their assigned role.','reveal-confirm');
  if(a==='reset')return confirmAction('Reset session?','Player seats survive. All secret roles, messages, reminders, votes and notes will be cleared.','reset-confirm');
  if(a==='random-reminder')return modal('Random reminder','<form data-form="random"><label>Reminder</label><select name="tag">'+reminders.map(x=>'<option>'+e(x)+'</option>').join('')+'</select><button class="button primary" type="submit">Assign to one living seat</button><p class="caption">This is a manual helper, not a rule-specific selection algorithm.</p></form>');
  const actions={
   'lock':{type:'lock',open:!state.joinOpen},'phase':{type:'phase',phase:b.dataset.phase},'alive':{type:'alive',playerId:pid,alive:pid?!find(pid)?.alive:false},
   'reveal':{type:'reveal',playerId:pid,reveal:pid?!find(pid)?.roleRevealed:false},'tag':{type:'tag',playerId:pid,tag:b.dataset.tag},'move':{type:'move',playerId:pid,delta:Number(b.dataset.delta)},
   'remove-confirm':{type:'remove',playerId:pid},'invite-confirm':{type:'invite-reset',playerId:pid},'role-delete-confirm':{type:'role-delete',roleId:pid},'shuffle-confirm':{type:'shuffle'},
   'reveal-confirm':{type:'reveal-all',reveal:true},'hide-all':{type:'reveal-all',reveal:false},'end-session':{type:'phase',phase:'ended'},'reset-confirm':{type:'reset'},
   'vote':{type:'vote',vote:b.dataset.vote},'close-vote':{type:'vote-close'},'clear-vote':{type:'vote-clear'}
  };
  if(actions[a]){await act(actions[a]);if(dialog.open)dialog.close();}
 }catch(err){toast(err.message,true);}
});
document.addEventListener('input',ev=>{
 if(ev.target.id==='pool-search'){poolQuery=ev.target.value;const list=$('#pool-list');if(list)list.innerHTML=poolRoleRows();}
});
document.addEventListener('change',ev=>{
 const input=ev.target;
 if(input.id==='pool-group'){poolGroup=input.value;const list=$('#pool-list');if(list)list.innerHTML=poolRoleRows();}
 if(input.id==='pool-duplicates'){poolDuplicates=input.checked;if(!poolDuplicates)poolDraft=[...new Set(poolDraft)];render();}
 if(input.classList.contains('pool-target')){
  if(input.value==='')poolTargets.delete(input.dataset.group);else poolTargets.set(input.dataset.group,Math.max(0,Math.min(state.players.length,Math.floor(Number(input.value)||0))));
  render();
 }
});
document.addEventListener('submit',async ev=>{
 const form=ev.target.closest('[data-form]');if(!form)return;ev.preventDefault();
 if(busy)return;
 const type=form.dataset.form,fields=Object.fromEntries(new FormData(form)),pid=form.dataset.id;
 try{
  if(type==='create'){
   busy=true;const result=await api('rooms','POST',{title:fields.title},false);storeToken(result.code,result.token);await enter(result.code);return;
  }
  if(type==='enter')return await enter(fields.code);
  if(type==='night-order-import'){
   let order=await readJSONInput(form,'orderFile','orderText',true);
   if(Array.isArray(order))order=order.find(x=>x?.id==='_meta');
   if(!order)throw new Error('Provide a night-order object');
   await act({type:'night-order-import',order});
   if(dialog.open)dialog.close();toast('Night order updated ('+state.nightOrderSummary.applied+' matched entries)');return;
  }
  if(type==='role'){
   await act({type:'role-save',roleId:pid||null,...fields,icon:fields.icon.trim()});
   if(dialog.open)dialog.close();return;
  }
  if(type==='script-import'){
   const script=await readJSONInput(form,'scriptFile','scriptText',true);
   const catalog=await readJSONInput(form,'catalogFile','catalogText');
   await act({type:'role-import',script,catalog});
   if(dialog.open)dialog.close();
   toast('Imported: '+state.script.added+' added, '+state.script.resolved+' resolved, '+(state.script.enriched||0)+' supplemented, '+state.script.skipped+' skipped');
   return;
  }
  if(type==='join'){
   busy=true;const invite=new URLSearchParams(location.hash.slice(1)).get('invite');
   const result=await api('rooms/'+room+'/join','POST',{name:fields.name,invite},false);
   storeToken(room,result.token);session=result.token;state=result.state;const u=new URL(location.href);u.hash='';history.replaceState({},'',u);render();return;
  }
  const actions={add:{type:'add',name:fields.name},rename:{type:'rename',playerId:pid,name:fields.name},role:{type:'role-save',roleId:pid||null,...fields},assign:{type:'role-assign',playerId:pid,roleId:fields.roleId},tag:{type:'tag',playerId:pid,tag:fields.tag},notes:{type:'notes',playerId:pid,notes:fields.notes},message:{type:'message',playerId:pid,message:fields.message},random:{type:'random-tag',tag:fields.tag},nominate:{type:'nominate',nominator:fields.nominator,target:fields.target},proxy:{type:'vote-proxy',playerId:fields.playerId,vote:fields.vote}};
  if(actions[type]){await act(actions[type]);if(dialog.open)dialog.close();}
 }catch(err){toast(err.message,true);}finally{busy=false;}
});
async function poll(){
 if(!room||!state||busy||polling||dialog.open||document.activeElement.matches('input,textarea,select'))return;
 polling=true;
 try{
  const next=await api('rooms/'+room+'/state');
  const changed=next.revision!==state.revision||next.viewer!==state.viewer||!online;state=next;online=true;
  if(changed)render();
 }catch{if(online){online=false;render();}}finally{polling=false}
}
setInterval(()=>{if(!document.hidden)poll()},2200);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()});
const url=getParams(),initial=url.searchParams.get('room');
if(initial){landing();enter(initial,url.searchParams.get('view')).catch(err=>{state=null;room='';landing();toast(err.message,true)})}else landing();
