import test from 'node:test';import {randomUUID} from 'node:crypto';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import worker from '../dist/server/index.js';
const sqlite=new DatabaseSync(':memory:');for(const f of ['0000_rooms.sql','0001_access_grants.sql','0002_member_accounts.sql','0003_social.sql','0004_files.sql','0005_moderation.sql','0006_player_scores.sql','0007_turkubox.sql','0008_general_points.sql','0009_music_categories_effects.sql'])sqlite.exec(readFileSync('drizzle/'+f,'utf8'));
const DB={prepare(sql){let p=sqlite.prepare(sql);return {bind(...params){return {async first(){return p.get(...params)},async all(){return {results:p.all(...params)}},async run(){let v=p.run(...params);return {meta:{changes:Number(v.changes)}}}}}}}};
const memoryBucket=new Map();const BUCKET={async put(k,d){memoryBucket.set(k,new Uint8Array(d))},async get(k){return memoryBucket.has(k)?{body:memoryBucket.get(k)}:null},async delete(k){memoryBucket.delete(k)}};const env={DB,BUCKET,OWNER_EMAIL:'owner@example.test'};
const ownHeaders={'oai-authenticated-user-id':'owner-site-id','oai-authenticated-user-email':'owner@example.test'};
async function api(act,data={},expected=200,owner=false){let res=await worker.fetch(new Request('https://test.example/api/'+act,{method:'POST',headers:{'Content-Type':'application/json',...(owner?ownHeaders:{})},body:JSON.stringify(data)}),env);let out=await res.json();assert.equal(res.status,expected,JSON.stringify(out));return out}
// All accounts in this file exist exclusively in the in-memory SQLite test database.
let seq=0;
const fixturePassword=()=>randomUUID();
const managementFixture=fixturePassword(),replacementFixture=fixturePassword();
// NANP 555-0100 through 555-0199: reserved fictional numbers, never contacted.
function fictionalPhone(index){assert(index>=0&&index<100);return '+1202555'+String(100+index).padStart(4,'0')}

async function register(label){const phone=fictionalPhone(++seq),password=fixturePassword();let v=await api('access-register',{label:label+' Test',phone,password,consent:true});const list=await api('admin-list',{},200,true);return {v,phone,password,grant:list.members.find(m=>m.phone===phone),pass:v.accessPass}}
async function grant(label){const x=await register(label);await api('admin-approve',{id:x.grant.id,confirmCode:x.v.membership.confirmCode},200,true);return x}
test('member requests need owner phone confirmation; login, revocation, private details and club renaming',async()=>{
 await api('create',{name:'Unknown',type:'batak'},403);
 await api('admin-list',{},403);await api('admin-name',{name:'Hacker'},403);
 await api('access-register',{label:'Test Person',phone:fictionalPhone(0),password:fixturePassword(),consent:false},400);
 const x=await register('Applicant');assert.equal(x.v.membership.status,'pending');assert.equal(x.v.access,null);
 await api('lobby',{accessPass:x.pass},403);await api('admin-list',{accessPass:x.pass},403);
 await api('admin-approve',{id:x.grant.id,confirmCode:x.v.membership.confirmCode,accessPass:x.pass},403);
 await api('admin-approve',{id:x.grant.id,confirmCode:x.v.membership.confirmCode==='000000'?'FFFFFF':'000000'},409,true);
 const list=await api('admin-list',{},200,true);let item=list.members.find(m=>m.id===x.grant.id);assert.equal(item.phone,x.phone);assert(!('member_password'in item));assert(!('member_confirm'in item));assert(!('confirmCode'in item));
 await api('admin-approve',{id:x.grant.id,confirmCode:x.v.membership.confirmCode},200,true);
 let status=await api('access-status',{accessPass:x.pass});assert.equal(status.access.kind,'member');assert(!('phone'in status.access));
 await api('access-login',{phone:x.phone,password:fixturePassword()},401);
 let login=await api('access-login',{phone:x.phone,password:x.password});assert.equal(login.access.kind,'member');assert.notEqual(login.accessPass,x.pass);
 await api('lobby',{accessPass:x.pass},403);await api('lobby',{accessPass:login.accessPass});
 await api('admin-name',{name:'Örnek Kulüp',accessPass:login.accessPass},403);
 await api('admin-name',{name:'Örnek Kulüp'},200,true);
 assert.equal((await api('access-status',{})).clubName,'Örnek Kulüp');assert.equal((await api('lobby',{accessPass:login.accessPass})).clubName,'Örnek Kulüp');
 const manifest=await worker.fetch(new Request('https://test.example/manifest.webmanifest'),env);assert.equal((await manifest.json()).name,'Örnek Kulüp');
 await api('admin-name',{name:'Kahve Zamanı'},200,true);
 let y=await register('Rejected');await api('admin-reject',{id:y.grant.id},200,true);await api('lobby',{accessPass:y.pass},403);assert.equal((await api('access-status',{accessPass:y.pass})).membership.status,'rejected');
 await api('admin-revoke',{id:x.grant.id},200,true);await api('lobby',{accessPass:login.accessPass},403);
 assert.equal((await api('access-status',{accessPass:login.accessPass})).membership.status,'removed');
 await api('access-register',{label:'Other Person',phone:x.phone,password:fixturePassword(),consent:true},409);
 await api('access-redeem',{code:'abcdabcdabcdabcdabcdabcd'},410);
 await api('admin-create',{label:'Legacy',days:1},410,true);
});
test('authorized room, independent guests, takeover, hidden cards, voice signal privacy, revoked member evicted',async()=>{let owner=await api('create',{name:'Owner',type:'hoskin',title:'Test',rules:{teams:true,minBid:350,follow:'free'}},200,true);let id=owner.room.id;let a=await grant('A'),b=await grant('B'),c=await grant('C'),d=await grant('D');let guests=[];for(const [i,x] of [a,b,c,d].entries()){let g=await api('join',{room:id,name:'Guest '+i,role:i===3?'spectator':'player',accessPass:x.pass});guests.push({...g,pass:x.pass,grant:x.grant})}let [guest,guest2,guest3,spectator]=guests;assert.equal(guest.room.seats[0].name,'Owner');await api('state',{room:id,token:guest.token,accessPass:guest2.pass},401);await api('start',{room:id,token:owner.token},200,true);let state=await api('state',{room:id,token:guest.token,accessPass:guest.pass});assert.equal(state.room.game.hand.length,25);assert(!('hands'in state.room.game));assert.equal(state.room.rules.minBid,550);await api('voice',{room:id,token:owner.token,enabled:true},200,true);await api('voice',{room:id,token:guest.token,accessPass:guest.pass,enabled:true});await api('signal',{room:id,token:owner.token,to:guest.room.me,kind:'offer',data:{type:'offer',sdp:'example'}},200,true);assert.equal((await api('state',{room:id,token:guest.token,accessPass:guest.pass})).room.signals.length,1);assert.equal((await api('state',{room:id,token:guest2.token,accessPass:guest2.pass})).room.signals.length,0);await api('leave',{room:id,token:owner.token},200,true);let newOwner=await api('state',{room:id,token:guest.token,accessPass:guest.pass});assert.equal(newOwner.room.owner,guest.room.me);await api('admin-create',{label:'Table manager',days:1,accessPass:guest.pass},403);await api('seat',{room:id,token:spectator.token,accessPass:spectator.pass,seat:0});await api('admin-revoke',{id:guest.grant.id},200,true);await api('state',{room:id,token:guest.token,accessPass:guest.pass},403);let next=await api('state',{room:id,token:guest2.token,accessPass:guest2.pass});assert.equal(next.room.members.find(m=>m.id===guest.room.me).online,false);assert.notEqual(next.room.owner,guest.room.me)});
test('four-table club lobby: concurrent cap, private member listing, spectator switching and room reactivation',async()=>{
 sqlite.exec('DELETE FROM rooms');
 await api('lobby',{},403);
 const guests=await grant('Visitor');
 const requests=Array.from({length:5},(_,i)=>worker.fetch(new Request('https://test.example/api/create',{method:'POST',headers:{'Content-Type':'application/json',...ownHeaders},body:JSON.stringify({name:'Owner',title:'Table '+i,type:['batak','okey','hoskin'][i%3]})}),env));
 const responses=await Promise.all(requests);
 assert.equal(responses.filter(x=>x.status===200).length,4);
 assert.equal(responses.filter(x=>x.status===409).length,1);
 const tables=await Promise.all(responses.filter(x=>x.status===200).map(x=>x.json()));
 let list=await api('lobby',{accessPass:guests.pass});
 assert.equal(list.limit,4);assert.equal(list.activeCount,4);assert.equal(list.tables.length,4);
 for(const r of list.tables){assert.equal(r.players.filter(Boolean).length,1);assert(!('members'in r));assert(!('token'in r));assert(!('chat'in r));assert(!('game'in r));}
 const [a,b,c,d]=tables;
 const v=await api('join',{room:a.room.id,name:'Visitor',role:'spectator',accessPass:guests.pass});
 assert.equal(v.room.seat,null);
 await api('voice',{room:a.room.id,token:v.token,enabled:true,accessPass:guests.pass});
 await api('chat',{room:a.room.id,token:v.token,text:'Table A',accessPass:guests.pass});
 await api('leave',{room:a.room.id,token:v.token,accessPass:guests.pass});
 const next=await api('join',{room:b.room.id,name:'Visitor',role:'spectator',accessPass:guests.pass});
 assert.equal(next.room.seat,null);assert.equal(next.room.chat.length,0);assert.equal(next.room.members.find(m=>m.id===next.room.me).voice,false);
 await api('state',{room:a.room.id,token:v.token,accessPass:guests.pass},401);
 list=await api('lobby',{accessPass:guests.pass});
 assert.equal(list.tables.find(x=>x.id===a.room.id).spectators,0);
 assert.equal(list.tables.find(x=>x.id===b.room.id).spectators,1);
 await api('leave',{room:c.room.id,token:c.token},200,true);
 assert.equal((await api('lobby',{accessPass:guests.pass})).activeCount,3);
 const e=await api('create',{name:'Owner',type:'batak'},200,true);
 await api('join',{room:c.room.id,name:'Visitor',role:'spectator',accessPass:guests.pass},409);
 await api('leave',{room:e.room.id,token:e.token},200,true);
 assert.equal((await api('join',{room:c.room.id,name:'Visitor',role:'spectator',accessPass:guests.pass})).room.seat,null);
 assert.equal((await api('lobby',{accessPass:guests.pass})).activeCount,4);
 await api('admin-revoke',{id:guests.grant.id},200,true);
 await api('lobby',{accessPass:guests.pass},403);
});
test('standalone conversation room does not consume a game table; only authorized members, chat and voice isolation, capacity',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const games=[];for(let i=0;i<4;i++)games.push(await api('create',{name:'Player',type:'batak',title:'Masa '+i},200,true));
 let lobby=await api('lobby',{},200,true),id=lobby.chatRoom.id;assert.equal(lobby.chatRoom.count,0);assert.equal(lobby.activeCount,4);assert.equal(lobby.chatRoom.limit,8);
 await api('join',{room:id,name:'Uninvited'},403);
 const a=await grant('Sohbet A'),b=await grant('Sohbet B');
 const first=await api('join',{room:id,name:'A',role:'player',accessPass:a.pass});assert.equal(first.room.type,'chat');assert.equal(first.room.seat,null);assert.equal(first.room.game,null);
 const second=await api('join',{room:id,name:'B',accessPass:b.pass});assert.equal(second.room.seat,null);
 await api('seat',{room:id,token:first.token,seat:0,accessPass:a.pass},403);
 await api('start',{room:id,token:first.token,accessPass:a.pass},403);
 await api('chat',{room:id,token:first.token,text:'Merhaba',accessPass:a.pass});
 let other=await api('state',{room:id,token:second.token,accessPass:b.pass});assert.equal(other.room.chat[0].text,'Merhaba');
 await api('voice',{room:id,token:first.token,enabled:true,accessPass:a.pass});await api('voice',{room:id,token:second.token,enabled:true,accessPass:b.pass});
 await api('signal',{room:id,token:first.token,accessPass:a.pass,to:second.room.me,kind:'offer',data:{type:'offer',sdp:'dummy'}});
 other=await api('state',{room:id,token:second.token,accessPass:b.pass});assert.equal(other.room.signals.length,1);
 let game=await api('state',{room:games[0].room.id,token:games[0].token},200,true);assert.equal(game.room.chat.length,0);assert.equal(game.room.signals.length,0);
 lobby=await api('lobby',{},200,true);assert.equal(lobby.tables.length,4);assert.equal(lobby.activeCount,4);assert.equal(lobby.chatRoom.count,2);
 await api('create',{name:'Player',type:'okey'},409,true);
 const extra=[];for(let i=0;i<6;i++){const g=await grant('Extra '+i);const r=await api('join',{room:id,name:'Extra '+i,accessPass:g.pass});extra.push({g,r})}
 const ninth=await grant('Ninth');await api('join',{room:id,name:'Ninth',accessPass:ninth.pass},400);
 await api('leave',{room:id,token:first.token,accessPass:a.pass});
 const next=await api('join',{room:id,name:'Ninth',accessPass:ninth.pass});assert.equal(next.room.seat,null);
 await api('admin-revoke',{id:b.grant.id},200,true);await api('state',{room:id,token:second.token,accessPass:b.pass},403);
 for(const {g,r} of extra)await api('leave',{room:id,token:r.token,accessPass:g.pass});
 await api('leave',{room:id,token:next.token,accessPass:ninth.pass});
 const fresh=await api('join',{room:id,name:'A again',accessPass:a.pass});assert.equal(fresh.room.chat.length,0);assert.equal(fresh.room.signals.length,0);
 await api('leave',{room:games[0].room.id,token:games[0].token},200,true);await api('create',{name:'New game',type:'hoskin'},200,true);
 assert.equal((await api('lobby',{},200,true)).activeCount,4);
});
test('separate deputy password grants only member management; owner alone can rotate, disable and rename',async()=>{
 await api('admin-management-set',{password:managementFixture},403);
 await api('admin-management-set',{password:managementFixture},200,true);
 await api('access-management-login',{password:fixturePassword()},401);
 const login=await api('access-management-login',{password:managementFixture}),managementPass=login.managementPass;
 assert.equal((await api('access-status',{managementPass})).management,true);
 assert.equal((await api('access-status',{managementPass})).access,null);
 await api('lobby',{managementPass},403);
 let x=await register('Deputy approval');
 let list=await api('admin-list',{managementPass});assert.equal(list.owner,false);assert(list.members.some(m=>m.phone===x.phone));
 await api('admin-approve',{id:x.grant.id,confirmCode:x.v.membership.confirmCode,managementPass});
 assert.equal((await api('access-status',{accessPass:x.pass})).access.kind,'member');
 await api('admin-revoke',{id:x.grant.id,managementPass});
 await api('lobby',{accessPass:x.pass},403);
 await api('admin-delete',{id:x.grant.id,managementPass});
 await api('admin-name',{name:'Not allowed',managementPass},403);
 await api('admin-management-set',{password:fixturePassword(),managementPass},403);
 await api('admin-management-disable',{managementPass},403);
 await api('admin-management-set',{password:replacementFixture},200,true);
 await api('admin-list',{managementPass},403);
 const replacement=await api('access-management-login',{password:replacementFixture});
 await api('admin-list',{managementPass:replacement.managementPass});
 await api('admin-management-disable',{},200,true);
 await api('admin-list',{managementPass:replacement.managementPass},403);
});
test('robots fill each game and finish complete hands with private opponent cards',async()=>{
 sqlite.exec('DELETE FROM rooms');
 for(const type of ['batak','hoskin','okey','classic']){
  const o=await api('create',{name:'Owner',type},200,true),args={room:o.room.id,token:o.token};
  await api('start',args,400,true);
  let {room}=await api('start',{...args,autoBots:true},200,true);assert.equal(room.seats.filter(s=>s.bot).length,type==='hoskin'?2:3);assert(!('hands' in room.game));
  let count=0;while(room.game.phase!=='done'&&count++<1200){
   let g=room.game;
   if(g.turn!==0){
    // Advance the test clock by moving timestamps, not by sleeping several seconds per robot.
    const stored=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(o.room.id).state);
    stored.game.lastActionAt=Date.now()-4000;stored.game.turnStartedAt=Date.now()-4000;stored.game.trickRevealUntil=0;
    sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(stored),o.room.id);
    ({room}=await api('state',args,200,true));continue;
   }
   let a;if(g.phase==='prebid')a={kind:'calc-ready'};else if(g.phase==='bid')a={kind:'bid',value:type==='hoskin'&&g.bid===0?550:0};else if(g.phase==='bid-confirm')a={kind:'confirm-bid'};else if(g.phase==='start-confirm')a={kind:'begin'};else if(g.phase==='bury-take')a={kind:'bury-take'};else if(g.phase==='bury-select')a={kind:'bury',cards:g.hand.slice(0,5)};else if(g.phase==='ready')a={kind:'begin'};else if(g.phase==='trump')a={kind:'trump',value:0};else if(g.phase==='meld')a={kind:'declare'};else if(['okey','classic'].includes(type))a=g.step==='draw'?{kind:'draw',source:'stock'}:{kind:'discard',card:g.hand[0]};else a={kind:'play',card:g.legal[0]};
   ({room}=await api('play',{...args,action:a},200,true));
  }
  assert.equal(room.game.phase,'done',type);assert(room.game.startedAt&&room.game.endedAt&&room.game.turnMs.length===(type==='hoskin'?3:4));assert(!('scoreEntries' in room.game));await api('leave',args,200,true);
 }
});
test('social directory, invitation privacy, private talk, DND and moderation',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const a=await grant('Konusan'),b=await grant('Arkadas'),c=await grant('Yabanci'),aa={accessPass:a.pass},bb={accessPass:b.pass},cc={accessPass:c.pass},target='guest:'+b.grant.id;
 await api('social-list',{},403);await api('social-list',bb);let out=await api('social-list',aa);assert(out.users.find(x=>x.id===target).online);assert(!('phone'in out.users[0]));
 await api('social-dnd',{...bb,enabled:true});await api('social-send',{...aa,to:target,kind:'talk'},400);await api('social-dnd',{...bb,enabled:false});
 await api('social-send',{...aa,to:target,kind:'talk'});await api('social-send',{...aa,to:target,kind:'talk'},400);
 let incoming=(await api('social-list',bb)).invites.find(x=>x.kind==='talk'&&x.status==='pending');assert(incoming);assert(!(await api('social-list',cc)).invites.some(x=>x.id===incoming.id));
 await api('social-answer',{...cc,invite:incoming.id,answer:'accepted'},400);
 let {roomId}=await api('social-answer',{...bb,invite:incoming.id,answer:'accepted'});assert(roomId.startsWith('ffffca'));
 await api('join',{...cc,room:roomId,name:'Stranger'},403);await api('join',{room:roomId,name:'Owner'},403,true);
 let one=await api('join',{...aa,room:roomId,name:'A'}),two=await api('join',{...bb,room:roomId,name:'B'});assert(one.room.privateRoom);assert.equal(two.room.members.length,2);assert.equal((await api('lobby',aa)).tables.length,0);
 await api('chat',{...aa,room:roomId,token:one.token,text:'amk merhaba'});let st=await api('state',{...bb,room:roomId,token:two.token});assert.equal(st.room.chat[0].text,'..... merhaba');
 await api('react',{...aa,room:roomId,token:one.token,emoji:'☕'});st=await api('state',{...bb,room:roomId,token:two.token});assert.equal(st.room.reactions[0].emoji,'☕');
 await api('social-offline',aa);assert.equal((await api('social-list',bb)).users.find(x=>x.id==='guest:'+a.grant.id).online,false);
 await api('leave',{...aa,room:roomId,token:one.token});await api('leave',{...bb,room:roomId,token:two.token});
});
test('turn limit needs all seated humans to approve; team scores are shared',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const o=await api('create',{name:'Owner',type:'batak',rules:{teams:true}},200,true),args={room:o.room.id,token:o.token},a=await grant('Team');let j=await api('join',{room:o.room.id,accessPass:a.pass,name:'Team'});
 await api('turn-propose',{...args,seconds:10},200,true);await api('start',{...args,autoBots:true},400,true);
 await api('turn-vote',{room:o.room.id,token:j.token,accessPass:a.pass,accept:true});
 const {room}=await api('start',{...args,autoBots:true},200,true);assert.equal(room.game.turnLimit,10);assert.equal(room.rules.teams,true);
 await api('turn-propose',{...args,seconds:20},400,true);
 const row=sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(o.room.id), state=JSON.parse(row.state);state.game.turnStartedAt=Date.now()-20000;sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(state),o.room.id);const next=await api('state',args,200,true);assert.equal(next.room.game.actions,room.game.actions);assert.equal(next.room.game.phase,'bid'); // auction requires an explicit decision, no automatic withdrawal
});

test('all room file uploads, downloads, and legacy attachment metadata are disabled',async()=>{
 sqlite.exec('DELETE FROM rooms; DELETE FROM club_file_chunks; DELETE FROM club_files');
 const a=await grant('File Sender'),b=await grant('File Receiver');
 const id='000000000000000000000001',x=await api('join',{room:id,name:'A',accessPass:a.pass}),y=await api('join',{room:id,name:'B',accessPass:b.pass});
 const sender={room:id,token:x.token,accessPass:a.pass},reader={room:id,token:y.token,accessPass:b.pass};
 for(const name of ['photo.png','video.mp4','document.pdf','note.txt','sheet.xlsx','audio.mp3'])await api('file-begin',{...sender,name,size:10},410);
 const fileId='a'.repeat(32),principal='guest:'+a.grant.id;
 sqlite.prepare('INSERT INTO club_files(id,room_id,sender,name,size,readers,created,expires,ready) VALUES(?,?,?,?,?,?,?,?,1)').run(fileId,id,principal,'legacy.pdf',4,JSON.stringify([principal,'guest:'+b.grant.id]),Date.now(),Date.now()+60000);
 sqlite.prepare('INSERT INTO club_file_chunks(file_id,part,payload) VALUES(?,?,?)').run(fileId,0,'dGVzdA==');
 let record=sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(id),r=JSON.parse(record.state);
 r.chat.push({id:'legacy',name:'Sender',text:'',file:{id:fileId,name:'legacy.pdf',size:4,expires:Date.now()+60000},readers:[principal,'guest:'+b.grant.id]});
 sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),id);
 for(const endpoint of ['file-info','file-read','file-part','file-finish','file-cancel'])await api(endpoint,{...reader,fileId,part:0,payload:'dGVzdA=='},410);
 await api('file-read',{room:id,fileId,part:0},410,true);
 const out=await api('state',reader);assert(!out.room.chat.some(m=>m.file));
 await api('chat',{...sender,text:'Yazılı sohbet açık.'});
 assert((await api('state',reader)).room.chat.some(m=>m.text==='Yazılı sohbet açık.'));
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM club_files WHERE id=?').get(fileId).n,1);
 sqlite.prepare('UPDATE club_files SET expires=0 WHERE id=?').run(fileId);
});
test('music recommendations use only validated public provider links and never autoplay',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const a=await grant('Music Friend'),owner=await api('create',{name:'Owner',type:'batak'},200,true);
 const room=owner.room.id,guest=await api('join',{room,name:'Listener',accessPass:a.pass});
 const ctx={room,token:owner.token};
 await api('music-share',{...ctx,provider:'youtube',value:'https://not-youtube.test/video'},400,true);
 await api('music-share',{...ctx,provider:'radio',value:'http://radio.example/stream'},400,true);
 await api('music-share',{...ctx,provider:'radio',value:'https://127.0.0.1/stream'},400,true);
 await api('music-share',{...ctx,provider:'radio',value:'https://radio.example/stream'},200,true);
 const other=await api('state',{room,token:guest.token,accessPass:a.pass});
 assert.deepEqual(other.room.chat.at(-1).music,{provider:'radio',value:'https://radio.example/stream'});
 await api('music-share',{...ctx,provider:'radio',value:'https://radio.example/stream2'},400,true);
});

test('complaints are only visible to management; no auto eviction; announcements are owner-only to publish and approved members only to read',async()=>{
 sqlite.exec('DELETE FROM club_reports; DELETE FROM club_announcements; DELETE FROM rooms');
 const a=await grant('Reporter'),b=await grant('Reported');
 const target='guest:'+b.grant.id;
 await api('social-report',{accessPass:a.pass,to:target,reason:'unknown',details:'Tanımıyorum'},200);
 await api('social-report',{accessPass:a.pass,to:target,reason:'unknown'},400);
 await api('social-report',{accessPass:a.pass,to:'guest:'+a.grant.id,reason:'unknown'},400);
 await api('admin-reports',{accessPass:a.pass},403);assert(!('reports' in await api('social-list',{accessPass:b.pass})));
 await api('lobby',{accessPass:b.pass});
 const reports=await api('admin-reports',{},200,true);assert.equal(reports.reports.length,1);assert.equal(reports.reports[0].target,target);
 await api('admin-report-resolve',{id:reports.reports[0].id},200,true);await api('lobby',{accessPass:b.pass});
 await api('admin-announcement-create',{accessPass:a.pass,title:'Yetkisiz',body:'Hayır'},403);
 await api('admin-announcement-create',{title:'Oyun gecesi',body:'Cuma 20:00',pinned:true},200,true);
 await api('social-announcements',{},403);
 const list=await api('social-announcements',{accessPass:a.pass});assert.equal(list.announcements[0].title,'Oyun gecesi');assert.equal(list.announcements[0].pinned,1);
 assert.equal((await api('social-list',{accessPass:b.pass})).announcements[0].title,'Oyun gecesi');
 await api('admin-announcement-delete',{id:list.announcements[0].id},200,true);
 assert.equal((await api('social-announcements',{accessPass:a.pass})).announcements.length,0);
 // A separately authenticated delegate can review complaints but cannot publish.
 const pass=fixturePassword();
 await api('admin-management-set',{password:pass},200,true);
 const delegate=await api('access-management-login',{password:pass});assert(delegate.managementPass);
 await api('admin-reports',{managementPass:delegate.managementPass});
 await api('admin-announcement-create',{managementPass:delegate.managementPass,title:'X',body:'Y'},403);
});
test('table congratulations and a playful boxing reminder target only valid players, no repeated nudge per turn',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const owner=await api('create',{name:'Owner',type:'okey',title:'Tebrik Test'},200,true),id=owner.room.id;
 const a=await grant('Tebrik Oyuncu'),guest=await api('join',{room:id,name:'Guest',role:'player',accessPass:a.pass});
 const oa={room:id,token:owner.token},ga={room:id,token:guest.token,accessPass:a.pass};
 await api('start',{...oa,autoBots:true},200,true);
 await api('react',{...ga,kind:'nudge',emoji:'🥊'},400);
 const stored=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(id).state);stored.game.turnStartedAt=Date.now()-7000;
 sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(stored),id);
 const nudge=await api('react',{...ga,kind:'nudge',emoji:'🥊'});
 assert.equal(nudge.room.reactions.at(-1).target,owner.room.me);
 assert.equal(nudge.room.reactions.at(-1).kind,'nudge');
 let state=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(id).state);
 state.members.find(m=>m.id===guest.room.me).lastReaction=Date.now()-3000;
 sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(state),id);
 await api('react',{...ga,kind:'nudge',emoji:'🥊'},400);
 await api('react',{...oa,kind:'congrats',emoji:'👏',target:'not-in-room'},400,true);
 const bravo=await api('react',{...oa,kind:'congrats',emoji:'👏',target:guest.room.me},200,true);
 assert.equal(bravo.room.reactions.at(-1).target,guest.room.me);
 assert.equal(bravo.room.reactions.at(-1).emoji,'👏');
 await api('react',{...oa,kind:'congrats',emoji:'🥊',target:guest.room.me},400,true);
 await api('leave',oa,200,true);await api('leave',ga);
});

test('normal Okey is available to approved members through existing game invitations',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const a=await grant('Normal Okey Davet'),b=await grant('Normal Okey Misafir'),aa={accessPass:a.pass},bb={accessPass:b.pass};
 await api('social-send',{...aa,to:'guest:'+b.grant.id,kind:'game',game:'classic'});
 const invite=(await api('social-list',bb)).invites.find(i=>i.game==='classic'&&i.status==='pending');assert(invite);
 await api('social-answer',{...bb,invite:invite.id,answer:'accepted'});
 const o=await api('create',{...aa,name:'Normal Okey',type:'classic'});
 const v=await api('join',{...bb,room:o.room.id,name:'Misafir',role:'player'});
 const start=await api('start',{...aa,room:o.room.id,token:o.token,autoBots:true});
 assert.equal(start.room.game.type,'classic');assert.equal(start.room.game.hand.length,15);
 const other=await api('state',{...bb,room:o.room.id,token:v.token});assert.equal(other.room.game.hand.length,14);
 assert(!('hands'in other.room.game));await api('leave',{...aa,room:o.room.id,token:o.token});await api('leave',{...bb,room:o.room.id,token:v.token});
});
test('profile photo belongs to the authenticated account and is visible only to approved table participants',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const a=await grant('PhotoOne'),b=await grant('PhotoTwo');
 const aa={accessPass:a.pass},bb={accessPass:b.pass};
 const avatar='data:image/jpeg;base64,'+Buffer.from([255,216,255,217]).toString('base64');
 await api('profile-save',{avatar},403);
 await api('profile-save',{...aa,avatar:'data:image/svg+xml;base64,PHN2Zz4='},400);
 await api('profile-save',{...aa,avatar});
 assert.equal((await api('profile-get',aa)).avatar,avatar);
 assert.equal((await api('profile-get',bb)).avatar,null);
 const o=await api('create',{...aa,type:'okey'});
 assert.equal(o.room.seats[0].avatar,avatar);
 const j=await api('join',{...bb,room:o.room.id});
 assert.equal(j.room.seats[0].avatar,avatar);
 await api('profile-save',{...aa,avatar:''});
 assert.equal((await api('state',{...bb,room:o.room.id,token:j.token})).room.seats[0].avatar,null);
});
test('paced robot mode preserves the active robot for visual tracking',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const o=await api('create',{name:'Owner',type:'batak'},200,true);
 const args={room:o.room.id,token:o.token};
 const {room}=await api('start',{...args,autoBots:true,pacedBots:true},200,true);
 const g=room.game;
 if(g.turn===0){const after=await api('play',{...args,action:{kind:'bid',value:0}},200,true);assert.notEqual(after.room.game.turn,0)}
 else {const state=await api('state',args,200,true);assert.equal(state.room.game.turn,g.turn)}
});
test('robot turns proceed right, across, left, then human; old rooms upgrade and discard is immediately collectible',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const o=await api('create',{name:'Owner',type:'okey'},200,true), id=o.room.id;
 const args={room:id,token:o.token,pacedBots:true};
 const state=()=>JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(id).state);
 const save=r=>sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),id);
 let {room}=await api('start',{...args,autoBots:true},200,true);
 // Simulate an already-open room from an older client.
 let old=state();old.pacedBots=false;save(old);
 const discard=room.game.hand[0];
 ({room}=await api('play',{...args,action:{kind:'discard',card:discard}},200,true));
 assert.equal(room.game.turn,1);assert.equal(room.game.actions,1);assert.equal(state().pacedBots,true);
 const turns=[1];
 for(let i=0;i<40&&room.game.turn!==0;i++){
   const before=room.game;
   // An immediate refresh must not advance a bot.
   let quiet=await api('state',args,200,true);assert.equal(quiet.room.game.actions,before.actions);
   let r=state();r.game.lastActionAt=Date.now()-2000;r.game.turnStartedAt=Date.now()-2000;save(r);
   let early=await api('state',args,200,true);assert.equal(early.room.game.actions,before.actions);
   r=state();r.game.lastActionAt=Date.now()-4000;r.game.turnStartedAt=Date.now()-4000;save(r);
   ({room}=await api('state',args,200,true));
   assert.equal(room.game.actions,before.actions+1);
   if(room.game.turn!==before.turn)turns.push(room.game.turn);
 }
 assert.deepEqual(turns,[1,2,3,0]);assert.equal(room.game.step,'draw');
 const taken=room.game.discard[3].at(-1);assert(Number.isInteger(taken));
 const actions=room.game.actions;
 ({room}=await api('play',{...args,action:{kind:'draw',source:'discard'}},200,true));
 assert.equal(room.game.turn,0);assert.equal(room.game.actions,actions+1);assert.equal(room.game.takenTile,taken);assert(room.game.hand.includes(taken));
});
test('official embedded music player passes site frame policy',async()=>{
 const res=await worker.fetch(new Request('https://test.example/'),env);
 assert.match(res.headers.get('Content-Security-Policy'),/frame-src[^;]*https:\/\/www\.youtube\.com(?: |;)/);
});
test('paced Batak retains final four cards for a 2.4-second reveal, prevents early play, and publishes opponent counts',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const o=await api('create',{name:'Owner',type:'batak'},200,true),id=o.room.id,args={room:id,token:o.token,pacedBots:true};
 await api('start',{...args,autoBots:true},200,true);
 const read=()=>JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(id).state);
 const save=r=>sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),id);
 let r=read(),g=r.game;
 g.phase='play';g.bid=5;g.bidder=0;g.trump=0;g.turn=0;
 g.trick=[1,2,3].map(seat=>({seat,card:g.hands[seat].shift()}));save(r);
 let before=await api('state',args,200,true);
 const card=before.room.game.legal[0];
 let after=await api('play',{...args,action:{kind:'play',card}},200,true);
 const pub=after.room.game;
 assert.equal(pub.lastTrick.length,4);assert.equal(pub.trick.length,0);assert.equal(pub.lastTrickWinner,pub.turn);
 assert(pub.trickRevealUntil>Date.now());assert.deepEqual(pub.won,read().game.won);assert.equal(pub.won.reduce((a,b)=>a+b,0),1);
 let stable=await api('state',args,200,true);assert.equal(stable.room.game.actions,pub.actions);
 await api('play',{...args,action:{kind:'play',card:before.room.game.legal[1]}},409,true);
 r=read();r.game.trickRevealUntil=Date.now()-4000;r.game.lastActionAt=Date.now()-4000;r.game.turnStartedAt=Date.now()-4000;save(r);
 stable=await api('state',args,200,true);
 if(pub.turn!==0){assert.equal(stable.room.game.actions,pub.actions+1);assert.equal(stable.room.game.trick.length,1)}
 else {const next=stable.room.game.legal[0];const played=await api('play',{...args,action:{kind:'play',card:next}},200,true);assert.equal(played.room.game.trick.length,1)}
});

test('four-human Batak automatically plays the sole legal card once, without robot fill or skipping the trick reveal',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const owner=await api('create',{name:'Owner',type:'batak'},200,true),id=owner.room.id;
 const args={room:id,token:owner.token,pacedBots:true};
 const guests=[];
 for(let i=0;i<3;i++){const person=await grant('Auto'+i);const joined=await api('join',{room:id,accessPass:person.pass});guests.push({room:id,token:joined.token,accessPass:person.pass,pacedBots:true})}
 await api('start',{...args,autoBots:false},200,true);
 const read=()=>JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(id).state);
 const save=r=>sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),id);
 let r=read(),g=r.game;
 Object.assign(g,{phase:'play',bid:5,bidder:0,trump:1,turn:0,hands:[[4,14,29],[5,7,15],[6,16,30],[8,17]],trick:[{seat:3,card:3}],lastActionAt:Date.now(),trickRevealUntil:0});save(r);
 const oldActions=g.actions;
 // A short pause exposes the previous throw before the forced card, just like a human move.
 let state=await api('state',args,200,true);assert.equal(state.room.game.actions,oldActions);
 r=read();r.game.lastActionAt=Date.now()-2000;save(r);
 const states=await Promise.all([api('state',args,200,true),api('state',guests[0])]);
 const after=read().game;assert.equal(after.actions,oldActions+1);assert.deepEqual(after.trick.at(-1),{seat:0,card:4});assert.deepEqual(after.hands[0],[14,29]);assert.equal(after.turn,1);
 assert.equal(after.soundEvents.at(-1).automatic,true);assert.equal(after.soundEvents.at(-1).seat,0);
 for(const x of states)assert(x.room.game.actions>=oldActions);
 // Now 2 legal higher spades are present: no auto move, even after the pacing delay.
 r=read();r.game.lastActionAt=Date.now()-2000;save(r);
 state=await api('state',guests[0]);assert.equal(state.room.game.turn,1);assert.equal(state.room.game.actions,oldActions+1);assert.deepEqual(state.room.game.legal,[5,7]);
 // Never play a forced lead during the 2.4s display of the previous completed trick.
 r=read();Object.assign(r.game,{turn:0,trick:[],hands:[[14],[15],[16],[17]],lastActionAt:Date.now()-2000,trickRevealUntil:Date.now()+2000});save(r);
 state=await api('state',args,200,true);assert.equal(state.room.game.actions,oldActions+1);assert.equal(state.room.game.trick.length,0);
 r=read();r.game.trickRevealUntil=Date.now()-1;save(r);
 state=await api('state',args,200,true);assert.equal(state.room.game.actions,oldActions+2);assert.deepEqual(state.room.game.trick,[{seat:0,card:14}]);
});

test('robot moves never occur before 3 seconds, including after a completed Batak trick and with legacy pacing disabled',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const owner=await api('create',{name:'Owner',type:'batak'},200,true),id=owner.room.id;
 const args={room:id,token:owner.token};
 await api('start',{...args,autoBots:true,pacedBots:false},200,true);
 const read=()=>JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(id).state);
 const save=r=>sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),id);
 let r=read();Object.assign(r.game,{phase:'play',turn:1,trump:1,bidder:0,bid:5,trick:[],lastActionAt:Date.now()-5000,turnStartedAt:Date.now()-2000,trickRevealUntil:Date.now()-2000});save(r);
 const count=r.game.actions;
 let state=await api('state',args,200,true);
 assert.equal(state.room.game.actions,count);assert.equal(state.room.game.turn,1);
 r=read();r.game.turnStartedAt=Date.now()-3200;r.game.trickRevealUntil=Date.now()-3200;save(r);
 state=await api('state',args,200,true);assert.equal(state.room.game.actions,count+1);assert.equal(state.room.game.turn,2);
 state=await api('state',args,200,true);assert.equal(state.room.game.actions,count+1);assert.equal(state.room.game.turn,2);
});

test('Tavla table has two real seats, third member is a spectator, and legal play is synchronized',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const owner=await api('create',{name:'Tavla Test',type:'tavla'},200,true);
 const id=owner.room.id;assert.equal(owner.room.seats.length,2);
 const a=await grant('Tavla Rakip'),b=await grant('Tavla Seyirci');
 const guest=await api('join',{room:id,name:'Rakip',role:'player',accessPass:a.pass});
 const observer=await api('join',{room:id,name:'Seyirci',role:'player',accessPass:b.pass});
 assert.equal(guest.room.seat,1);assert.equal(observer.room.seat,null);
 await api('seat',{room:id,token:observer.token,accessPass:b.pass,seat:2},400);
 let r=await api('start',{room:id,token:owner.token,autoBots:false,pacedBots:true},200,true);
 assert.equal(r.room.game.step,'opening');assert.deepEqual(r.room.game.dice,[]);
 r=await api('play',{room:id,token:owner.token,action:{kind:'roll'}},200,true);
 assert.equal(r.room.game.step,'move');assert.notEqual(r.room.game.dice[0],r.room.game.dice[1]);
 const fromOwner=r.room.game.turn===0;
 let actor=fromOwner?owner:guest;
 let state=await api('state',{room:id,token:actor.token,...(!fromOwner?{accessPass:a.pass}:{})},200,fromOwner);
 const m=state.room.game.legal[0];assert(m);
 await api('play',{room:id,token:observer.token,accessPass:b.pass,action:{kind:'move',...m}},400);
 const moved=await api('play',{room:id,token:actor.token,...(!fromOwner?{accessPass:a.pass}:{}),action:{kind:'move',...m}},200,fromOwner);
 const watched=await api('state',{room:id,token:observer.token,accessPass:b.pass});
 assert.deepEqual(watched.room.game.board,moved.room.game.board);assert.deepEqual(watched.room.game.legal,[]);
 const undone=await api('play',{room:id,token:actor.token,...(!fromOwner?{accessPass:a.pass}:{}),action:{kind:'undo'}},200,fromOwner);
 assert.deepEqual(undone.room.game.board,state.room.game.board);assert.deepEqual(undone.room.game.remaining,state.room.game.remaining);
 assert.equal((await api('lobby',{},200,true)).tables[0].players.length,2);
});

test('Patakla is a rate-limited table-only joke; it targets actual opponents and never changes score or round',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const owner=await api('create',{name:'Owner',type:'tavla',title:'Şaka Test'},200,true),id=owner.room.id;
 const member=await grant('Patakla Guest'),guest=await api('join',{room:id,name:'Guest',role:'player',accessPass:member.pass});
 const a={room:id,token:owner.token},b={room:id,token:guest.token,accessPass:member.pass};
 const start=await api('start',{...a,autoBots:true,pacedBots:true},200,true);
 await api('react',{...a,kind:'patakla',emoji:'✋',target:'not-here'},400,true);
 await api('react',{...a,kind:'patakla',emoji:'✋',target:owner.room.me},400,true);
 const joke=await api('react',{...a,kind:'patakla',emoji:'✋',target:guest.room.me},200,true);
 assert.equal(joke.room.reactions.at(-1).kind,'patakla');assert.equal(joke.room.reactions.at(-1).target,guest.room.me);
 const visible=await api('state',b);
 assert.equal(visible.room.reactions.at(-1).kind,'patakla');
 assert.deepEqual(joke.room.scores,start.room.scores);
 assert.equal(joke.room.game.actions,start.room.game.actions);assert.equal(joke.room.game.turn,start.room.game.turn);
 await api('react',{...a,kind:'patakla',emoji:'✋',target:guest.room.me},400,true);
 await api('leave',b);await api('leave',a,200,true);
});
test('Persistent account leaderboard records one result per hand and exposes no principals; time mode is persisted',async()=>{
 sqlite.exec('DELETE FROM rooms; DELETE FROM player_game_results');
 let o=await api('create',{type:'tavla',name:'Owner',rules:{timed:true,seconds:20}},200,true);
 let args={room:o.room.id,token:o.token};let {room}=await api('start',{...args,autoBots:true,pacedBots:true},200,true);assert.equal(room.game.turnLimit,20);
 const state=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(room.id).state);
 Object.assign(state.game,{turn:0,step:'move',board:Array(24).fill(0),bar:[0,0],off:[14,1],remaining:[1],dice:[1,2],turnStartedAt:Date.now(),confirmTurn:true});state.game.board[0]=1;state.game.board[12]=-14;
 sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(state),room.id);
 ({room}=await api('play',{...args,action:{kind:'quick',from:0}},200,true));assert.equal(room.game.step,'confirm');assert.equal(room.game.phase,'play');
 let score=await api('profile-stats',{},200,true);assert.equal(score.own.games,0);
 ({room}=await api('play',{...args,action:{kind:'confirm'}},200,true));assert.equal(room.game.phase,'done');assert.equal(room.game.outcomes[0],'win');assert(!('scoreEntries'in room.game));
 await api('state',args,200,true);await api('state',args,200,true);score=await api('profile-stats',{},200,true);
 assert.equal(score.own.games,1);assert.equal(score.own.points,1);assert.equal(score.own.wins,1);assert.equal(score.leaderboard.length,1);assert(!('principal'in score.leaderboard[0]));
 await api('start',{...args,autoBots:true,pacedBots:true},200,true);assert.equal((await api('profile-stats',{},200,true)).own.games,1);
});
test('legacy HOŞKİN lobby is normalized to 3 seats, and only 2 robots fill the table',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const o=await api('create',{name:'Owner',type:'hoskin'},200,true),args={room:o.room.id,token:o.token};
 const r=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(o.room.id).state);
 r.seats.push(null,null);r.scores.push(0,0);r.rules.players=5;
 sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),o.room.id);
 let {room}=await api('state',args,200,true);assert.equal(room.seats.length,3);assert.equal(room.rules.players,3);
 ({room}=await api('start',{...args,autoBots:true},200,true));assert.equal(room.seats.length,3);assert.equal(room.seats.filter(s=>s.bot).length,2);assert.deepEqual(room.game.counts,[25,25,25]);
});

test('TürküBox: members share durable links and authorized uploads, normalize artist spelling, and reject unauthorized changes',async()=>{
 const a=await grant('Türkü Bir'),b=await grant('Türkü İki');
 await api('turkubox-list',{},403);
 await api('turkubox-add',{accessPass:a.pass,title:'Invalid',url:'javascript:alert(1)'},400);
 const saved=await api('turkubox-add',{accessPass:a.pass,title:'Engin Nurşani - Deneme bağlantısı',url:'https://youtu.be/abcdefghijk?si=tracking'});
 assert.equal(saved.track.url,'https://www.youtube.com/watch?v=abcdefghijk');
 const repeat=await api('turkubox-add',{accessPass:b.pass,title:'Duplicate',url:'https://www.youtube.com/watch?v=abcdefghijk'});assert.equal(repeat.duplicate,true);
 for(const query of ['ENGİN NURŞANİ','engin nursani','ENgIn NuRsAnI']){const list=await api('turkubox-list',{accessPass:b.pass,query});assert.equal(list.total,1);assert.equal(list.tracks[0].id,saved.track.id);assert.equal(list.tracks[0].canRemove,false)}
 await api('turkubox-remove',{accessPass:b.pass,id:saved.track.id},403);
 const wav=new Uint8Array(46);const v=new DataView(wav.buffer);const put=(i,s)=>wav.set(new TextEncoder().encode(s),i);put(0,'RIFF');v.setUint32(4,38,true);put(8,'WAVE');put(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);put(36,'data');v.setUint32(40,2,true);
 const upload=async(pass,rights,blob=new Blob([wav],{type:'audio/wav'}))=>{const form=new FormData();form.set('title','Kendi sessiz test kaydım');form.set('rights',rights);form.set('file',blob,'test.wav');return worker.fetch(new Request('https://test.example/api/turkubox-upload',{method:'POST',headers:{'X-Kahve-Access':pass},body:form}),env)};
 assert.equal((await upload('','yes')).status,403);assert.equal((await upload(a.pass,'no')).status,400);assert.equal((await upload(a.pass,'yes',new Blob(['Not an audio file at all']))).status,400);
 const res=await upload(a.pass,'yes');assert.equal(res.status,200,await res.clone().text());const {track}=await res.json();assert.equal(track.contentType,'audio/wav');assert.equal(track.bytes,wav.length);
 const list=await api('turkubox-list',{accessPass:b.pass,query:'SESSİZ'});assert.equal(list.tracks[0].id,track.id);
 const audio=await worker.fetch(new Request('https://test.example/api/turkubox-audio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({accessPass:b.pass,id:track.id})}),env);assert.equal(audio.status,200);assert.deepEqual(new Uint8Array(await audio.arrayBuffer()),wav);
 await api('turkubox-audio',{id:track.id},403);await api('turkubox-remove',{accessPass:b.pass,id:track.id},403);await api('turkubox-remove',{accessPass:a.pass,id:track.id});assert.equal(memoryBucket.has('turkubox/'+track.id),false);await api('turkubox-remove',{id:saved.track.id},200,true);
});

test('table emoji may address an active seated player, never a stranger or the sender',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const owner=await api('create',{name:'Host',type:'classic'},200,true),member=await grant('Friend');
 const guest=await api('join',{room:owner.room.id,name:'Friend',accessPass:member.pass,role:'player'});
 const args={room:owner.room.id,token:owner.token};
 await api('react',{...args,emoji:'☕',target:'not-in-room'},400,true);
 await api('react',{...args,emoji:'☕',target:owner.room.me},400,true);
 const result=await api('react',{...args,emoji:'☕',target:guest.room.me},200,true);
 assert.equal(result.room.reactions.at(-1).target,guest.room.me);
 assert.equal(result.room.reactions.at(-1).targetName,guest.room.seats[guest.room.seat].name);
 const state=await api('state',{room:owner.room.id,token:guest.token,accessPass:member.pass});
 assert.equal(state.room.reactions.at(-1).emoji,'☕');
 assert.equal(state.room.reactions.at(-1).target,guest.room.me);
 await api('leave',args,200,true);await api('leave',{room:owner.room.id,token:guest.token,accessPass:member.pass});
});

test('Okey starts with 32 points, waits to draw, resets discard clock, and deducts from losers',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const owner=await api('create',{name:'Clock owner',type:'classic'},200,true);
 const args={room:owner.room.id,token:owner.token};
 assert.deepEqual(owner.room.scores,[32,32,32,32]);
 let {room}=await api('start',{...args,autoBots:true,pacedBots:true},200,true);
 assert.equal(room.game.turnLimit,15);
 await api('turn-set',{...args,seconds:9},400,true);
 await api('turn-set',{...args,seconds:61},400,true);
 ({room}=await api('turn-set',{...args,seconds:60},200,true));assert.equal(room.game.turnLimit,60);
 let r=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(room.id).state);
 r.game.step='draw';r.game.hands[0]=[0,2,4,6,8,10,12,14,16,18,20,22,24,26];r.game.turnStartedAt=Date.now()-70000;
 sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),room.id);
 ({room}=await api('state',args,200,true));assert.equal(room.game.step,'draw');
 ({room}=await api('play',{...args,action:{kind:'draw',source:'stock'}},200,true));assert.equal(room.game.step,'discard');assert(Date.now()-room.game.turnStartedAt<2000);
 r=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(room.id).state);
 Object.assign(r.game,{indicatorColor:3,indicatorRank:12,hands:[[0,52,1,53,2,54,3,55,4,56,5,57,6,58,7],...r.game.hands.slice(1)]});
 sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),room.id);
 ({room}=await api('play',{...args,action:{kind:'finish',card:7}},200,true));assert.deepEqual(room.scores,[32,28,28,28]);assert.deepEqual(room.game.tableDelta,[0,-4,-4,-4]);
});

test('Hoşkin explicit variants preserve correct seats, privacy, scoring and lobby mode',async()=>{
 sqlite.exec('DELETE FROM rooms');
 for(const mode of ['three','solo','teams']){
  const o=await api('create',{name:'Owner',type:'hoskin',rules:{mode,target:4550}},200,true),args={room:o.room.id,token:o.token};
  const n=mode==='three'?3:4;
  assert.equal(o.room.seats.length,n);assert.equal(o.room.rules.mode,mode);assert.equal(o.room.rules.teams,mode==='teams');
  let {room}=await api('start',{...args,autoBots:true},200,true);assert.equal(room.game.counts.length,n);assert.equal(room.game.hand.length,n===3?25:20);
  assert.equal(room.game.burialCount,n===3?5:0);assert.equal(room.seats.filter(x=>x.bot).length,n-1);
  assert.equal(room.game.analysis.plans.length,4);assert.equal(room.game.calcReady.length,n);
  const lobby=await api('lobby',{},200,true);assert.equal(lobby.tables.find(x=>x.id===room.id).mode,mode);
  await api('leave',args,200,true);
 }
});

test('GP proposals require all seated humans and a classic win credits 600 GP once',async()=>{
 sqlite.exec('DELETE FROM rooms; DELETE FROM player_game_results');
 const o=await api('create',{name:'Owner',type:'classic'},200,true),args={room:o.room.id,token:o.token};
 const guest=await grant('GP guest'),j=await api('join',{room:o.room.id,name:'GP guest',accessPass:guest.pass});
 assert.equal(o.room.gp,10000);assert.equal(j.room.gp,10000);
 await api('points-propose',{...args,stake:200,initial:36},200,true);
 await api('start',{...args,autoBots:true,pacedBots:true},400,true);
 await api('points-vote',{room:o.room.id,token:j.token,accessPass:guest.pass,accept:true});
 let {room}=await api('start',{...args,autoBots:true,pacedBots:true},200,true);assert.deepEqual(room.scores,[36,36,36,36]);
 const r=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(room.id).state);
 Object.assign(r.game,{turn:0,step:'discard',indicatorColor:3,indicatorRank:12,hands:[[0,52,1,53,2,54,3,55,4,56,5,57,6,58,7],...r.game.hands.slice(1)]});
 sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),room.id);
 ({room}=await api('play',{...args,action:{kind:'finish',card:7}},200,true));
 assert.equal(room.gp,10600);assert.deepEqual(room.game.gpDelta,[600,-200,-200,-200]);assert.deepEqual(room.scores,[36,32,32,32]);
 assert.equal((await api('state',{room:o.room.id,token:j.token,accessPass:guest.pass})).room.gp,9800);
 assert.equal((await api('state',args,200,true)).room.gp,10600);
});
test('9 or 11 match length: Batak ranks tricks, 101 ranks low penalty; GP settles at final',async()=>{
 sqlite.exec('DELETE FROM rooms; DELETE FROM player_game_results');
 for(const [type,hands] of [['batak',9],['okey',11]]){
  const o=await api('create',{name:'Owner',type,rules:{hands}},200,true),args={room:o.room.id,token:o.token};
  let {room}=await api('start',{...args,autoBots:true,pacedBots:true},200,true);assert.equal(room.game.matchHands,hands);
  const complete=async round=>{
   const r=JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE id=?').get(room.id).state);
   r.game.round=round;r.game.turn=0;r.game.phase='play';r.game.turnStartedAt=Date.now();r.game.trickRevealUntil=0;
   let action;
   if(type==='batak'){Object.assign(r.game,{hands:[[12],[],[],[]],trick:[{seat:1,card:0},{seat:2,card:1},{seat:3,card:2}],won:[3,3,3,3],trump:0,bidder:0,bid:5});action={kind:'play',card:12}}
   else{Object.assign(r.game,{step:'discard',taken:null,hands:[[0],[1],[2],[3]],opened:['sets',false,false,false],melds:[],discardPenalties:[0,0,0,0]});action={kind:'discard',card:0}}
   sqlite.prepare('UPDATE rooms SET state=? WHERE id=?').run(JSON.stringify(r),room.id);
   return (await api('play',{...args,action},200,true)).room;
  };
  room=await complete(hands-1);assert(!room.game.matchRanking);assert.deepEqual(room.game.gpDelta,[0,0,0,0]);
  if(type==='batak')assert.deepEqual(room.scores,[4,3,3,3]);else assert.deepEqual(room.scores,[-101,202,202,202]);
  await api('points-propose',{...args,stake:200,hands:9},400,true);
  ({room}=await api('start',{...args,autoBots:true,pacedBots:true},200,true));assert.equal(room.game.round,hands);
  room=await complete(hands);assert.equal(room.game.matchRanking[0].seat,0);assert.equal(room.game.matchWinner,0);assert.deepEqual(room.game.gpDelta,[600,-200,-200,-200]);
  if(type==='batak')assert.deepEqual(room.scores,[8,6,6,6]);else assert.deepEqual(room.scores,[-202,404,404,404]);
  ({room}=await api('start',{...args,autoBots:true,pacedBots:true},200,true));assert.equal(room.game.round,1);assert.deepEqual(room.scores,[0,0,0,0]);
 }
});
test('Hoşkin has three supported match targets and validates proposed targets',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const o=await api('create',{name:'Owner',type:'hoskin',rules:{mode:'three',target:3550}},200,true),args={room:o.room.id,token:o.token};
 assert.equal(o.room.rules.target,3550);
 await api('points-propose',{...args,stake:200,target:9999},400,true);
 await api('points-propose',{...args,stake:200,target:5550},200,true);
 const {room}=await api('start',{...args,autoBots:true,pacedBots:true},200,true);
 assert.equal(room.rules.target,5550);assert.equal(room.game.rules.target,5550);
});
test('music library query matches uppercase, Turkish ASCII and artist/title separated by punctuation; category filters are independent',async()=>{
 const a=await grant('Music Filter');
 const one=await api('turkubox-add',{accessPass:a.pass,title:'Barış Manço – Dönence',url:'https://youtu.be/AbCdEf12345',category:'song'});
 const two=await api('turkubox-add',{accessPass:a.pass,title:'Ahmet Kaya – Dışarda Kar Yağıyor',url:'https://youtu.be/aBcDeF54321',category:'folk'});
 for(const query of ['BARIŞ MANÇO DÖNENCE','baris manco donence','Barış Manço']){const v=await api('turkubox-list',{accessPass:a.pass,query});assert.equal(v.tracks[0].id,one.track.id)}
 for(const query of ['AHMET KAYA','ahmet disarda kar yagiyor','Dışarda Kar Yağıyor']){const v=await api('turkubox-list',{accessPass:a.pass,query});assert.equal(v.tracks[0].id,two.track.id)}
 assert.equal((await api('turkubox-list',{accessPass:a.pass,query:'Dönence',category:'folk'})).total,0);
 assert.equal((await api('turkubox-list',{accessPass:a.pass,query:'Dönence',category:'song'})).total,1);
 await api('turkubox-remove',{accessPass:a.pass,id:one.track.id});await api('turkubox-remove',{accessPass:a.pass,id:two.track.id});
});
test('personal sound assignment is private to selected player, owner can assign, member cannot assign others, and deleting resets',async()=>{
 const a=await grant('Effect A'),b=await grant('Effect B');
 const wav=new Uint8Array(46);wav.set(new TextEncoder().encode('RIFF'),0);wav.set(new TextEncoder().encode('WAVE'),8);
 const put=async(target,pass,owner=false,slot='manual-1')=>{const fd=new FormData();fd.set('slot',slot);fd.set('label','Oyun bitti');fd.set('target',target);fd.set('file',new Blob([wav],{type:'audio/wav'}),'test.wav');return worker.fetch(new Request('https://test.example/api/effects-upload',{method:'POST',headers:{'X-Kahve-Access':pass,...(owner?ownHeaders:{})},body:fd}),env)};
 assert.equal((await put('self','')).status,403);
 assert.equal((await put(b.grant.id,a.pass)).status,403);
 assert.equal((await put(b.grant.id,'',true)).status,200);
 assert.equal((await api('effects-list',{accessPass:b.pass})).effects[0].label,'Oyun bitti');
 assert.equal((await api('effects-list',{accessPass:a.pass})).effects.length,0);
 await api('effects-audio',{accessPass:a.pass,target:b.grant.id,slot:'manual-1'},403);
 const sound=await worker.fetch(new Request('https://test.example/api/effects-audio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({accessPass:b.pass,slot:'manual-1'})}),env);assert.equal(sound.status,200);assert.deepEqual(new Uint8Array(await sound.arrayBuffer()),wav);
 await api('effects-delete',{accessPass:b.pass,slot:'manual-1'});assert.equal((await api('effects-list',{accessPass:b.pass})).effects.length,0);
});
test('approved song importer remains inaccessible without its time-limited administrative key',async()=>{
 const r=await worker.fetch(new Request('https://test.example/api/turkubox-import',{method:'POST',headers:{'X-Kahve-Import':'wrong','X-Kahve-Song':'fake'},body:'not music'}),env);assert.equal(r.status,403);
});

test('shared table music is authoritative, visible to both players and isolated between rooms; stop is shared',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const o=await api('create',{name:'Owner',type:'batak'},200,true),a=await grant('Shared music'),b=await grant('Spectator');
 const room=o.room.id,host={room,token:o.token},j=await api('join',{room,name:'Friend',accessPass:a.pass}),friend={room,token:j.token,accessPass:a.pass};
 const sp=await api('join',{room,name:'Viewer',role:'spectator',accessPass:b.pass}),viewer={room,token:sp.token,accessPass:b.pass};
 const other=await api('create',{name:'Other',type:'classic'},200,true);
 await api('table-music-play',{...viewer,provider:'youtube',value:'AbCdEf12345'},400);
 await api('table-music-play',{...host,provider:'youtube',value:'https://wrong.example'},400,true);
 const t=await api('turkubox-add',{accessPass:a.pass,title:'Ortak test bağlantısı',url:'https://youtu.be/Shared12345'});
 const first=await api('table-music-play',{...friend,trackId:t.track.id});
 assert.equal(first.room.tableMusic.kind,'youtube');assert.equal(first.room.tableMusic.value,'Shared12345');assert.equal(first.room.tableMusic.by,j.room.memberName);
 const second=await api('state',host,200,true);assert.deepEqual(second.room.tableMusic,first.room.tableMusic);assert(second.room.serverNow>=second.room.tableMusic.startedAt);
 assert.deepEqual((await api('state',viewer)).room.tableMusic,first.room.tableMusic);
 assert.equal((await api('state',{room:other.room.id,token:other.token},200,true)).room.tableMusic,null);
 await api('table-music-stop',viewer,400);await api('table-music-stop',host,200,true);
 assert.equal((await api('state',friend)).room.tableMusic,null);
 // Uploaded track is resolved server-side, without trusting a client-supplied title.
 const uploadId='0123456789abcdef0123456789abcdef';
 sqlite.prepare("INSERT OR REPLACE INTO turkubox_tracks (id,kind,title,search_key,content_type,bytes,added_by,added_label,created,category) VALUES (?,'upload','Özgün test sesi','test','audio/wav',44,'test','test',?,'mixed')").run(uploadId,Date.now());
 const file=await api('table-music-play',{...host,trackId:uploadId,title:'Spoof'},200,true);
 assert.equal(file.room.tableMusic.kind,'upload');assert.equal(file.room.tableMusic.trackId,uploadId);assert.equal(file.room.tableMusic.title,'Özgün test sesi');
});
test('table invites reserve the exact open player seat on accept, reject other recipients and never silently seat spectators',async()=>{
 sqlite.exec('DELETE FROM rooms');
 const host=await api('create',{name:'Host',type:'tavla'},200,true);
 const friend=await grant('Friend'),extra=await grant('Other');
 const aa={room:host.room.id,token:host.token};
 for(const x of [friend,extra])await api('social-send',{...aa,to:'guest:'+x.grant.id,kind:'table',game:'batak'},200,true);
 const incoming=async x=>(await api('social-list',{accessPass:x.pass})).invites.find(i=>i.kind==='table'&&i.room_id===host.room.id&&i.status==='pending');
 const inv=await incoming(friend),other=await incoming(extra);assert.equal(inv.game,'tavla');
 await api('social-answer',{accessPass:extra.pass,invite:inv.id,answer:'accepted'},400);
 const accepted=await api('social-answer',{accessPass:friend.pass,invite:inv.id,answer:'accepted'});
 assert.equal(accepted.roomId,host.room.id);assert.equal(accepted.joined.room.id,host.room.id);assert.equal(accepted.joined.room.seat,1);
 assert.ok(accepted.joined.token);assert.equal((await api('state',{...aa},200,true)).room.seats[1].name,accepted.joined.room.memberName);
 await api('social-answer',{accessPass:extra.pass,invite:other.id,answer:'accepted'},409);
 assert.ok(await incoming(extra));
 await api('start',{...aa,autoBots:false},200,true);
 await api('leave',{accessPass:friend.pass,room:host.room.id,token:accepted.joined.token});
 const replacement=await api('social-answer',{accessPass:extra.pass,invite:other.id,answer:'accepted'});
 assert.equal(replacement.joined.room.seat,1);
});
