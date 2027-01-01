import {fail,check,newGame,gameAction,publicGame,botAction,forcedBatakCard} from './game.js';
import {hoOptions,hoFinalize,hoRanking} from './hoskin.js';
import {accessIdentity,accessAction,ownerIdentity,clubName,digest} from './access.js';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
// Single-range serving keeps streamed background audio usable on mobile Safari.
function musicResponse(request,encoded){
 const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),total=bytes.length;
 const h={'Content-Type':'audio/mpeg','Cache-Control':'public,max-age=86400','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff'};
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:h});
 if(request.method==='HEAD')return new Response(null,{headers:{...h,'Content-Length':String(total)}});
 const range=request.headers.get('Range');
 if(!range)return new Response(bytes,{headers:{...h,'Content-Length':String(total)}});
 const m=/^bytes=(\d*)-(\d*)$/.exec(range);
 let a=m?.[1]?Number(m[1]):m?.[2]?Math.max(0,total-Number(m[2])):NaN;
 let b=m?.[1]&&m?.[2]?Math.min(total-1,Number(m[2])):total-1;
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||a>=total||b<a)return new Response(null,{status:416,headers:{...h,'Content-Range':'bytes */'+total}});
 return new Response(bytes.slice(a,b+1),{status:206,headers:{...h,'Content-Range':`bytes ${a}-${b}/${total}`,'Content-Length':String(b-a+1)}});
}
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
const random=(n=16)=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('');
const clean=(x,n=32)=>String(x??'').trim().slice(0,n);
const now=()=>Date.now();
const MAX_TABLES=4, ROOM_IDLE=90000, CHAT_LIMIT=8, CHAT_ID='000000000000000000000001';
const PRIVATE_PREFIX='ffffca';
const roomCutoff=()=>now()-ROOM_IDLE;
const roomLimitMessage='Dört masa da kullanımda. Bir masa boşalınca tekrar dene.';
const active=(m,t=now())=>m&&!m.left&&!m.accessBlocked&&t-m.seen<ROOM_IDLE;
function manage(r){const owner=r.members.find(m=>m.id===r.owner);if(!active(owner)){const next=r.members.find(m=>active(m)&&m.seat!==null)||r.members.find(m=>active(m));if(next)r.owner=next.id}}
const DEFAULT_GP=10000,DEFAULT_GP_GAME=200;
const validGP=n=>Number.isInteger(n)&&n>=0&&n<=10000;
const validOkeyStart=n=>Number.isInteger(n)&&n>=1&&n<=999;
const gpFor=(r,m)=>r.gpMap?.get(m?.principal)??DEFAULT_GP;
async function loadGP(db,r){
 const keys=[...new Set(r.members.filter(m=>!m.left&&m.principal).map(m=>m.principal))];
 const rows=keys.length?(await db.prepare('SELECT principal, SUM(gp_delta) AS delta FROM player_game_results WHERE principal IN ('+keys.map(()=>'?').join(',')+') GROUP BY principal').bind(...keys).all()).results:[];
 Object.defineProperty(r,'gpMap',{value:new Map(rows.map(x=>[x.principal,DEFAULT_GP+(x.delta||0)])),configurable:true});
}
async function accountGP(db,principal){const v=await db.prepare('SELECT COALESCE(SUM(gp_delta),0) AS delta FROM player_game_results WHERE principal=?').bind(principal).first();return DEFAULT_GP+(v?.delta||0)}
function gameGPDistribution(outcomes,amount){
 const winners=outcomes.map((x,i)=>x==='win'?i:-1).filter(i=>i>=0),losers=outcomes.map((x,i)=>x==='loss'?i:-1).filter(i=>i>=0);
 if(!winners.length||!losers.length||!validGP(amount))return outcomes.map(()=>0);
 const pool=losers.length*amount;return outcomes.map((x,i)=>x==='loss'?-amount:x==='win'?Math.floor(pool/winners.length)+(winners.indexOf(i)<pool%winners.length?1:0):0);
}
function view(r,m){const photo=x=>r.avatarMap?.get(x.principal)||null;return {id:r.id,name:r.name,type:r.type,rules:r.rules,owner:r.owner,me:m.id,seat:m.seat,memberName:m.name,gp:gpFor(r,m),gpStake:r.gpStake??DEFAULT_GP_GAME,okeyStart:r.okeyStart??32,batakHands:r.batakHands??9,okeyHands:r.okeyHands??9,pointsProposal:r.pointsProposal||null,tableMusic:r.tableMusic||null,serverNow:now(),members:r.members.filter(x=>!x.left).map(x=>({id:x.id,name:x.name,gp:gpFor(r,x),avatar:photo(x),seat:x.seat,online:active(x),voice:active(x)&&x.voice===true,joined:x.joined||null,voiceMs:(x.voiceTotal||0)+(active(x)&&x.voice&&x.voiceSince?now()-x.voiceSince:0),speechMs:x.speechMs||0})),seats:r.seats.map((id,i)=>{let x=r.members.find(m=>m.id===id);return active(x)?{id:x.id,name:x.name,gp:gpFor(r,x),avatar:photo(x),online:true,voice:x.voice===true}:r.autoBots&&r.game?{id:'robot-'+i,name:'Robot '+(i+1),online:true,bot:true,voice:false}:x&&!x.left?{id:x.id,name:x.name,online:false,voice:false}:null}),autoBots:!!r.autoBots,turnProposal:r.turnProposal||null,created:r.created||null,privateRoom:!!r.allowed,joined:m.joined||null,reactions:(r.reactions||[]).filter(x=>x.at>now()-6000),scores:r.scores,chat:r.chat.slice(-60).filter(x=>!x.file).map(({readers,...message})=>message),game:publicGame(r.game,m.seat??-1),revision:r.revision,signals:r.signals.filter(x=>m.voice&&x.to===m.id&&x.at>now()-120000&&r.members.some(p=>p.id===x.from&&active(p)&&p.voice))}}
function normalizeHoskinRoom(r){
 if(r.type!=='hoskin')return false;
 let changed=false;
 const options=hoOptions(r.rules),n=options.players;
 if(r.seats.length!==n){
  r.seats=Array.from({length:n},(_,i)=>r.seats[i]??null);
  r.scores=Array.from({length:n},(_,i)=>r.scores[i]??0);
  for(const m of r.members)if(m.seat!==null&&(m.seat>=n||r.seats[m.seat]!==m.id))m.seat=null;
  changed=true;
 }
 if(r.game&&r.game.hands?.length!==n){r.game=null;changed=true;}
 if(r.rules?.mode!==options.mode||r.rules?.players!==n||r.rules?.teams!==options.teams){r.rules={...r.rules,...options};changed=true;}
 return changed;
}
async function mutate(db,id,fn){for(let i=0;i<12;i++){let row=await db.prepare('SELECT revision,state,updated FROM rooms WHERE id=?').bind(id).first();if(!row)fail('Masa bulunamadı. Davet bağlantısını kontrol et.',404);let r=JSON.parse(row.state);r.revision=row.revision;let normalized=normalizeHoskinRoom(r);if(normalizeTableRules(r))normalized=true;let accessChanged=(await refreshMembers(db,r))||normalized;if(r.game?.phase==='done'&&r.game?.scoreEntries&&r.game.scoreRevision===r.revision){await persistScores(db,r);await loadGP(db,r)}let result=await fn(r);if(result?.readOnly&&!accessChanged)return result.value;r.revision=row.revision+1;const cutoff=roomCutoff(), updated=r.members.some(m=>active(m))?now():0;const change=await db.prepare('UPDATE rooms SET revision=?,state=?,updated=? WHERE id=? AND revision=? AND (id=? OR substr(id,1,6)=\'ffffca\' OR updated>? OR ?=0 OR (SELECT COUNT(*) FROM rooms WHERE updated>? AND id<>? AND substr(id,1,6)<>\'ffffca\')<?)').bind(r.revision,JSON.stringify(r),updated,id,row.revision,CHAT_ID,cutoff,updated,cutoff,CHAT_ID,MAX_TABLES).run();if(change.meta.changes===1){if(r.game?.scoreEntries&&r.game.scoreRevision===r.revision)await persistScores(db,r);await loadGP(db,r);return result?.value instanceof Function?result.value(r):result?.value;}if(id!==CHAT_ID&&!id.startsWith(PRIVATE_PREFIX)&&row.updated<=cutoff&&updated>0){const count=await db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE updated>? AND id<>? AND substr(id,1,6)<>\'ffffca\'').bind(cutoff,CHAT_ID).first();if(count.n>=MAX_TABLES)fail(roomLimitMessage,409)}}fail('Masa meşgul. Tekrar dene.',409)}
async function loadAvatars(db,r){
 const keys=[...new Set(r.members.filter(m=>!m.left&&m.principal).map(m=>'avatar:'+m.principal))];
 const rows=keys.length?(await db.prepare('SELECT key,value FROM club_settings WHERE key IN ('+keys.map(()=>'?').join(',')+')').bind(...keys).all()).results:[];
 Object.defineProperty(r,'avatarMap',{value:new Map(rows.map(x=>[x.key.slice(7),x.value])),configurable:true});
}
async function refreshMembers(db,r){await loadAvatars(db,r);await loadGP(db,r);let ids=[...new Set(r.members.filter(x=>!x.left&&x.principal?.startsWith('guest:')).map(x=>x.principal.slice(6)))];let valid=new Set();if(ids.length){let res=await db.prepare('SELECT id FROM access_grants WHERE id IN ('+ids.map(()=>'?').join(',')+") AND member_state='active' AND revoked_at IS NULL AND expires>?").bind(...ids,now()).all();valid=new Set(res.results.map(x=>x.id))}let changed=false;for(let m of r.members){if(m.left)continue;let blocked=!m.principal||m.principal.startsWith('guest:')&&!valid.has(m.principal.slice(6));if(Boolean(m.accessBlocked)!==blocked){m.accessBlocked=blocked;if(blocked)m.voice=false;changed=true}}return changed}
function member(r,token,principal){let x=r.members.find(m=>m.token===token&&m.principal===principal&&!m.left&&!m.accessBlocked);if(!x)fail('Masaya yeniden katılmalısın.',401);return x}
function joinRoom(r,name,role,principal){r.members=r.members.filter(m=>!m.left&&(m.seat!==null||active(m)));check(r.members.length<(r.type==='chat'?CHAT_LIMIT:24),r.type==='chat'?'Muhabbet odası dolu. Bir kişi ayrılınca tekrar deneyebilirsin.':'Masa dolu.');let seat=r.type==='chat'||role==='spectator'?null:r.seats.findIndex((id,i)=>vacant(r,i));if(seat===-1)seat=null;const m={id:random(8),token:random(24),name,seat,principal,joined:now(),seen:now(),voice:false,left:false};r.members.push(m);if(seat!==null){let old=r.members.find(x=>x.id===r.seats[seat]);if(old)old.seat=null;r.seats[seat]=m.id;}manage(r);return m}
function addChat(r,m,msg){r.chat.push({id:random(6),name:m.name,text:msg,at:now()});r.chat=r.chat.slice(-60)}
function vacant(r,p){let id=r.seats[p],old=r.members.find(x=>x.id===id);return !id||!old||old.left||!active(old)}
function takeSeat(r,m,p){check(r.type!=='chat','Muhabbet odasında oyuncu koltuğu yok.');check(Number.isInteger(p)&&p>=0&&p<r.seats.length,'Geçersiz koltuk.');check(m.seat===null,'Zaten oyuncusun.');check(vacant(r,p),'Koltuk dolu.');let old=r.members.find(x=>x.id===r.seats[p]);if(old)old.seat=null;r.seats[p]=m.id;m.seat=p}
function markHoWinner(r){if(r.type!=='hoskin')return;delete r.game.matchWinner;delete r.game.matchRanking;const ranking=hoRanking(r.scores,r.rules.target,r.rules.teams);if(ranking){r.game.matchRanking=ranking;r.game.matchWinner=ranking[0].seat;r.game.matchWinners=ranking.filter(x=>x.score===ranking[0].score).flatMap(x=>x.partner===undefined?[x.seat]:[x.seat,x.partner])}else delete r.game.matchWinners}
function censorText(text){return text.replace(/(?<![\p{L}\p{N}])(?:amk|aq|orospu|siktir|sikik|piç|pezevenk|yarrak|göt|oç|s[\s._*-]*[iı1][\s._*-]*k[\s._*-]*t[\s._*-]*[iı1][\s._*-]*r|a[\s._*-]*m[\s._*-]*k)(?![\p{L}\p{N}])/giu,'.....')}
const timedTable=r=>['classic','okey','batak','hoskin'].includes(r.type);
const validTurnSeconds=n=>Number.isInteger(n)&&n>=10&&n<=60;
function normalizeTableRules(r){
 if(!timedTable(r)||r.tableRulesV2)return false;
 r.tableRulesV2=true;
 if(r.type==='classic')r.scores=r.seats.map(()=>r.okeyStart??32);
 const seconds=validTurnSeconds(r.turnProposal?.seconds)?r.turnProposal.seconds:validTurnSeconds(r.rules?.seconds)&&r.rules?.timed?r.rules.seconds:15;
 if(r.turnProposal&&!validTurnSeconds(r.turnProposal.seconds))delete r.turnProposal;
 r.rules={...r.rules,timed:true,seconds};
 if(r.game&&r.game.phase!=='done'){r.game.turnLimit=seconds;r.game.turnStartedAt=now();}
 return true;
}
function turnExpired(g){return !!g&&g.phase!=='done'&&!['prebid','bid','bid-confirm','start-confirm','bury-take','bury-select'].includes(g.phase)&&!(['classic','okey'].includes(g.type)&&g.step==='draw')&&!!g.turnLimit&&now()-(g.turnStartedAt||now())>=g.turnLimit*1000;}
function timedAction(g,p,a,automatic=false){const start=g.lastActionAt||g.turnStartedAt||now(),oldTurn=g.turn,oldPhase=g.phase,oldStep=g.step,oldBid=g.bid||0,oldTrick=['batak','hoskin'].includes(g.type)?g.trick.length:0;gameAction(g,p,a);if(['batak','hoskin'].includes(g.type)&&oldTrick===g.hands.length-1&&g.trick.length===0){g.trickRevealUntil=now()+2400;}g.soundSeq=(g.soundSeq||0)+1;g.soundEvents=[...(g.soundEvents||[]),{seq:g.soundSeq,kind:a.kind,seat:p,...(['hoskin','batak'].includes(g.type)&&['bid','bid-pass'].includes(a.kind)?(a.kind==='bid-pass'?{pass:true,temporary:true}:Number(a.value)===0?{pass:true,complete:true}:{bid:g.bid,raise:oldBid?g.bid-oldBid:0}):{}),...(oldPhase==='bid'&&g.phase!=='bid'&&g.auctionConfirmed?{auctionFinal:true}:{}),turnChanged:g.turn!==oldTurn,...(automatic?{automatic:true}:{})}].slice(-16);if(!g.turnMs)g.turnMs=g.hands?g.hands.map(()=>0):[0,0];g.turnMs[a.kind==='undo'?oldTurn:p]+=Math.max(0,now()-start);g.lastActionAt=now();if(g.turn!==oldTurn||g.phase!==oldPhase||(['classic','okey'].includes(g.type)&&oldStep!==g.step)||['batak','hoskin'].includes(g.type)&&oldTrick===g.hands.length-1)g.turnStartedAt=['batak','hoskin'].includes(g.type)&&oldTrick===g.hands.length-1&&g.phase!=='done'?g.trickRevealUntil:now();if(g.phase==='done')g.endedAt=now()}
function resultOutcome(r,i){
 const g=r.game,teams=r.rules?.teams===true;
 if(['classic','okey','tavla'].includes(g.type)){if(g.winner===null||g.winner===undefined)return 'draw';return g.winner===i||teams&&g.winner%2===i%2?'win':'loss'}
 if(g.type==='hoskin'||g.type==='batak'){
  const b=g.bidder,contract=g.delta[b]>=0;
  const same=i===b||teams&&i%2===b%2;
  return same===contract?'win':'loss';
 }
 return 'draw';
}
function snapshotScores(r){
 const g=r.game;if(g.phase!=='done')return;
 const prev=g.scoreEntries||r.seats.flatMap((id,i)=>{const m=r.members.find(x=>x.id===id);return m?.principal&&active(m)?[{principal:m.principal,label:m.name,seat:i}]:[]});
 g.outcomes=r.seats.map((_,i)=>resultOutcome(r,i));
 // Freeze the GP outcome at actual completion. Old hands are not charged retroactively.
 let gpOutcomes=g.outcomes;
 if(['batak','okey','hoskin'].includes(g.type)){
  if(!g.matchRanking)gpOutcomes=g.outcomes.map(()=> 'draw');
  else gpOutcomes=r.scores.map((_,i)=>g.matchWinners.includes(i)?'win':'loss');
 }
 g.gpDelta=gameGPDistribution(gpOutcomes,g.gpStake??0);
 g.scoreEntries=prev.map(x=>({...x,points:g.type==='okey'?-(g.delta[x.seat]||0):(g.delta[x.seat]||0)+(g.indicatorDelta?.[x.seat]||0),outcome:g.outcomes[x.seat],gpDelta:g.gpDelta[x.seat]??0}));
 g.scoreRevision=r.revision+1;
}
async function persistScores(db,r){
 const g=r.game;
 const statements=(g.scoreEntries||[]).map(x=>db.prepare("INSERT INTO player_game_results(room_id,hand_id,principal,label,game_type,points,outcome,revision,gp_delta) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(room_id,hand_id,principal) DO UPDATE SET points=excluded.points,outcome=excluded.outcome,revision=excluded.revision,label=excluded.label,gp_delta=excluded.gp_delta WHERE excluded.revision>=player_game_results.revision").bind(r.id,String(g.startedAt)+':'+g.round,x.principal,x.label,g.type,x.points,x.outcome,g.scoreRevision,x.gpDelta??0));
 if(statements.length){if(db.batch)await db.batch(statements);else for(const stmt of statements)await stmt.run()}
}
function finishScore(r){const g=r.game;if(r.rules?.teams&&r.type==='batak'){const bidTeam=g.bidder%2,totals=[g.won[0]+g.won[2],g.won[1]+g.won[3]];if(totals[bidTeam]<g.bid)totals[bidTeam]=-g.bid;g.delta=[totals[0],totals[1],totals[0],totals[1]];}else if(r.rules?.teams&&r.type==='okey'){const d=g.delta,totals=[d[0]+d[2],d[1]+d[3]];g.delta=[totals[0],totals[1],totals[0],totals[1]];}if(r.type==='classic'){const points=Math.max(0,...g.delta);g.tableDelta=r.seats.map((_,i)=>g.winner==null||i===g.winner||r.rules?.teams&&i%2===g.winner%2?0:-points);r.scores=r.scores.map((v,i)=>Math.max(0,v+g.tableDelta[i]));}else if(r.type==='batak'){
 const earned=r.rules?.teams?g.won.map((n,i)=>n+g.won[(i+2)%4]):g.won;
 g.tableDelta=earned;r.scores=r.scores.map((s,i)=>s+(earned[i]??0));
 if(g.round>=(g.matchHands??r.batakHands??9)){
  const entries=r.rules?.teams?[0,1].map(seat=>({seat,partner:seat+2,score:r.scores[seat]})):r.scores.map((score,seat)=>({seat,score}));
  entries.sort((a,b)=>b.score-a.score||a.seat-b.seat);g.matchRanking=entries.map((x,i)=>({...x,rank:i&&entries[i-1].score===x.score?entries.findIndex(y=>y.score===x.score)+1:i+1}));
  g.matchWinner=entries[0].seat;g.matchWinners=entries.filter(x=>x.score===entries[0].score).flatMap(x=>x.partner===undefined?[x.seat]:[x.seat,x.partner]);
 }
 }else r.scores=r.scores.map((s,i)=>s+(g.delta?.[i]??0));
 if(r.type==='okey'&&g.round>=(g.matchHands??r.okeyHands??9)){
  const entries=r.rules?.teams?[0,1].map(seat=>({seat,partner:seat+2,score:r.scores[seat]})):r.scores.map((score,seat)=>({seat,score}));
  entries.sort((a,b)=>a.score-b.score||a.seat-b.seat);g.matchRanking=entries.map((x,i)=>({...x,rank:entries.findIndex(y=>y.score===x.score)+1}));
  g.matchWinner=entries[0].seat;g.matchWinners=entries.filter(x=>x.score===entries[0].score).flatMap(x=>x.partner===undefined?[x.seat]:[x.seat,x.partner]);
 }
 markHoWinner(r);snapshotScores(r)}
function advanceBots(r){
 if(!r.game||r.game.phase==='done')return false;
 let g=r.game,changed=false;
 if(r.pacedBots&&(now()-(g.lastActionAt||0)<900||now()<(g.trickRevealUntil||0)))return false;
 let expired=turnExpired(g);
 for(let i=0;i<256&&g.phase!=='done';i++){
  if(!r.seats.some(id=>active(r.members.find(m=>m.id===id))))break;
  const turn=g.phase==='prebid'&&r.autoBots?(g.calcReady.findIndex((ready,i)=>!ready&&vacant(r,i))<0?g.turn:g.calcReady.findIndex((ready,i)=>!ready&&vacant(r,i))):g.turn,phase=g.phase,forced=forcedBatakCard(g,turn);
  const robot=r.autoBots&&vacant(r,turn);
  // Forced moves apply even in a four-human game, but leave time to see each card and completed trick.
  // Do not auto-play for an empty seat in a room with robot filling disabled.
  const automatic=forced!==null&&!vacant(r,turn);
  if(!robot&&!expired&&!automatic)break;
  // A real robot must wait at least three seconds after the last visible action
  // or the start of its new turn (after the previous trick reveal), whichever is later.
  if(robot&&now()-Math.max(g.lastActionAt||0,g.turnStartedAt||0,g.trickRevealUntil||0)<3000)break;
  if(automatic&&(now()-(g.lastActionAt||0)<900||now()<(g.trickRevealUntil||0)))break;
  timedAction(g,turn,automatic?{kind:'play',card:forced}:botAction(g,turn),automatic);
  expired=turnExpired(g);
  changed=true;if(r.pacedBots||automatic||robot)break;
 }
 if(changed&&g.phase==='done'){finishScore(r)}
 return changed;
}
async function socialAction(db,identity,a,act){
 const me=identity.principal,t=now(),label=censorText(identity.label||'Platform sahibi');
 // Presence only records activity timestamps and a user's selected availability.
 await db.prepare("INSERT INTO club_presence (principal,label,seen) VALUES (?,?,?) ON CONFLICT(principal) DO UPDATE SET label=excluded.label,seen=excluded.seen").bind(me,label,t).run();
 if(act==='social-dnd'){await db.prepare('UPDATE club_presence SET dnd=? WHERE principal=?').bind(a.enabled===true?1:0,me).run();return {ok:true}}
 if(act==='social-offline'){await db.prepare('UPDATE club_presence SET seen=0 WHERE principal=?').bind(me).run();return {ok:true}}
 if(act==='social-announcements'){return {announcements:(await db.prepare('SELECT id,title,body,created,pinned FROM club_announcements ORDER BY pinned DESC,created DESC LIMIT 50').bind().all()).results}}
 if(act==='social-report'){
  let to=String(a.to||''),targetLabel='';
  if(a.member){const row=await db.prepare('SELECT state FROM rooms WHERE id=?').bind(String(a.room||'')).first();check(row,'Oda bulunamadı.');let r=JSON.parse(row.state);await refreshMembers(db,r);if(r.allowed&&!r.allowed.includes(me))fail('Bu özel odaya davetli değilsin.',403);const self=member(r,String(a.token||''),me);check(active(self),'Odaya yeniden katıl.');let target=r.members.find(x=>x.id===a.member&&!x.left&&x.principal);check(target,'Katılımcı bulunamadı.');to=target.principal;targetLabel=target.name;}
  check(to!==me,'Kendi hesabını bildiremezsin.');
  const target=to.startsWith('guest:')?await db.prepare("SELECT label FROM access_grants WHERE id=? AND member_state='active' AND revoked_at IS NULL AND expires>?").bind(to.slice(6),t).first():to.startsWith('owner:')?await db.prepare('SELECT label FROM club_presence WHERE principal=?').bind(to).first():null;check(target,'Üye bulunamadı.');targetLabel=censorText(target.label||targetLabel);
  const reason=String(a.reason||'');check(['unknown','harassment','abuse','other'].includes(reason),'Bir şikâyet nedeni seç.');const details=censorText(clean(a.details,350));
  const result=await db.prepare("INSERT INTO club_reports (id,reporter,reporter_label,target,target_label,reason,details,created) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM club_reports WHERE reporter=? AND created>?)<5 AND NOT EXISTS (SELECT 1 FROM club_reports WHERE reporter=? AND target=? AND status='pending')").bind(random(12),me,label,to,targetLabel,reason,details,t,me,t-86400000,me,to).run();check(result.meta.changes===1,'Bu kişi için inceleme bekleyen bildirimin var veya günlük sınır doldu.');return {ok:true};
 }
 if(act==='social-list'){
  if(t-lastFileCleanup>60000){lastFileCleanup=t;try{await cleanupFiles(db)}catch(e){lastFileCleanup=0;console.error('Expired file cleanup failed',e)}}
  const users=(await db.prepare("SELECT 'guest:'||id AS principal,label FROM access_grants WHERE member_state='active' AND revoked_at IS NULL AND expires>? ORDER BY label LIMIT 500").bind(t).all()).results;
  const presence=(await db.prepare('SELECT principal,label,seen,dnd FROM club_presence').bind().all()).results;
  for(const p of presence.filter(p=>p.principal.startsWith('owner:')))users.push({principal:p.principal,label:p.label});
  const locations=new Map(),rows=(await db.prepare('SELECT state FROM rooms WHERE updated>?').bind(roomCutoff()).all()).results;
  for(const row of rows){const r=JSON.parse(row.state);await refreshMembers(db,r);for(const m of r.members.filter(m=>active(m)))locations.set(m.principal,r.allowed?'Özel muhabbet':r.type==='chat'?'Muhabbet Odası':r.name);}
  const invites=(await db.prepare("SELECT id,sender,recipient,label,kind,game,room_id,status,created,updated FROM club_invites WHERE (recipient=? OR sender=?) AND created>? ORDER BY updated DESC LIMIT 60").bind(me,me,t-86400000).all()).results;
  const announcements=(await db.prepare('SELECT id,title,body,created,pinned FROM club_announcements ORDER BY pinned DESC,created DESC LIMIT 5').bind().all()).results;return {me,announcements,dnd:!!presence.find(p=>p.principal===me)?.dnd,users:users.filter(u=>u.principal!==me).map(u=>{let p=presence.find(p=>p.principal===u.principal);return {id:u.principal,label:censorText(u.label),online:!!p&&t-p.seen<90000,dnd:!!p?.dnd,location:locations.get(u.principal)||''}}),invites};
 }
 if(act==='social-send'){
  const to=String(a.to||''),kind=String(a.kind||'');check(to!==me&&['poke','game','talk','table'].includes(kind),'Geçersiz davet.');
  let eligible=to.startsWith('guest:')?await db.prepare("SELECT id FROM access_grants WHERE id=? AND member_state='active' AND revoked_at IS NULL AND expires>?").bind(to.slice(6),t).first():to.startsWith('owner:')?await db.prepare('SELECT principal FROM club_presence WHERE principal=?').bind(to).first():null;
  check(eligible,'Üye bulunamadı.');let p=await db.prepare('SELECT dnd FROM club_presence WHERE principal=?').bind(to).first();check(!p?.dnd,'Bu üye rahatsız edilmek istemiyor.');
  const sent=await db.prepare('SELECT COUNT(*) AS n FROM club_invites WHERE sender=? AND created>?').bind(me,t-60000).first();check(sent.n<10,'Bir dakika içinde çok fazla davet gönderdin.');
  const roomId=String(a.room||'');let dest=null,game=['batak','okey','hoskin','classic','tavla'].includes(a.game)?a.game:null;
  if(kind==='table'){const row=await db.prepare('SELECT state FROM rooms WHERE id=?').bind(roomId).first();check(row,'Masa bulunamadı.');const r=JSON.parse(row.state);check(!r.allowed&&r.type!=='chat'&&r.members.some(m=>m.principal===me&&active(m)),'Bu masaya davet gönderemezsin.');dest=r.id;game=r.type;}
  const ins=await db.prepare("INSERT INTO club_invites (id,sender,recipient,label,kind,game,room_id,created,updated) SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM club_invites WHERE sender=? AND recipient=? AND kind=? AND created>?)").bind(random(12),me,to,label,kind,game,dest,t,t,me,to,kind,t-30000).run();
  check(ins.meta.changes===1,'Aynı kişiye biraz önce davet gönderdin.');return {ok:true};
 }
 if(act==='social-answer'){
  const invitation=await db.prepare('SELECT * FROM club_invites WHERE id=? AND recipient=?').bind(String(a.invite||''),me).first();check(invitation&&invitation.status==='pending'&&invitation.created>t-86400000,'Davet artık geçerli değil.');
  check(['accepted','declined','later'].includes(a.answer),'Yanıt geçersiz.');
  let dest=invitation.room_id;
  if(a.answer==='accepted'&&invitation.kind==='talk'){
   dest=PRIVATE_PREFIX+invitation.id.slice(0,18);
   const r={id:dest,name:'Özel Muhabbet',type:'chat',allowed:[invitation.sender,me],created:t,rules:null,owner:null,members:[],seats:[null,null,null,null],scores:[0,0,0,0],chat:[],game:null,signals:[],revision:0};
   await db.prepare('INSERT OR IGNORE INTO rooms (id,revision,state,updated) VALUES (?,0,?,0)').bind(dest,JSON.stringify(r)).run();
  }
  if(a.answer==='accepted'&&invitation.kind==='table'){
   const claim=await db.prepare("UPDATE club_invites SET status='accepted',updated=? WHERE id=? AND recipient=? AND status='pending'").bind(t,invitation.id,me).run();
   check(claim.meta.changes===1,'Davet zaten yanıtlandı.');
   try{const joined=await mutate(db,dest,async r=>{
    check(!r.allowed&&r.type!=='chat'&&r.members.some(m=>m.principal===invitation.sender&&active(m)),'Davet eden artık masada değil.');
    let m=r.members.find(x=>x.principal===me&&!x.left&&(x.seat!==null||active(x)));
    const seat=r.seats.findIndex((_,i)=>vacant(r,i));
    if(m?.seat!==null&&m?.seat!==undefined&&r.seats[m.seat]===m.id){m.seen=now();}
    else{
     if(seat<0)fail('Masa dolu. Boş oyuncu koltuğu yok.',409);
     if(m){m.seat=null;takeSeat(r,m,seat);m.seen=now();}
     else m=joinRoom(r,label,'player',me);
    }
    manage(r);await loadAvatars(db,r);await loadGP(db,r);
    return {value:rr=>({token:m.token,room:view(rr,m)})};
   });
   return {ok:true,roomId:dest,joined};
   }catch(e){await db.prepare("UPDATE club_invites SET status='pending',updated=? WHERE id=? AND recipient=? AND status='accepted' AND updated=?").bind(t,invitation.id,me,t).run();throw e;}
  }
  const v=await db.prepare("UPDATE club_invites SET status=?,room_id=?,updated=? WHERE id=? AND recipient=? AND status='pending'").bind(a.answer,dest,t,invitation.id,me).run();check(v.meta.changes===1,'Davet zaten yanıtlandı.');return {ok:true,roomId:a.answer==='accepted'?dest:null};
 }
 fail('İşlem bulunamadı.',404)
}
function tableYoutubeId(url){
 try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;const h=u.hostname.toLowerCase();const id=h==='youtu.be'?u.pathname.split('/')[1]:['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','www.youtube-nocookie.com'].includes(h)?u.searchParams.get('v')||(/^\/(?:embed|shorts|live)\//.test(u.pathname)?u.pathname.split('/')[2]:null):null;return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:null}catch{return null}
}
function validatedMusic(provider,value){
 if(provider==='youtube'){check(/^[A-Za-z0-9_-]{11}$/.test(String(value)), 'Geçerli bir YouTube video bağlantısı gir.');return {provider,value:String(value)}}
 if(provider==='radio'){
  let u;try{u=new URL(String(value))}catch{fail('Doğrudan HTTPS radyo yayın adresi gir.',400)}
  check(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.href.length<=600&&/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(u.hostname)&&!/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)&&!/[.](?:local|localhost|internal|lan|home|test|invalid)$/i.test(u.hostname),'Doğrudan, herkese açık HTTPS yayın adresi gir.');
  return {provider,value:u.href}
 }
 fail('Geçersiz müzik kaynağı.',400);
}
let lastFileCleanup=0;
async function cleanupFiles(db){
 const t=now();await db.prepare('DELETE FROM club_file_chunks WHERE file_id IN (SELECT id FROM club_files WHERE expires<=?)').bind(t).run();
 await db.prepare('DELETE FROM club_files WHERE expires<=?').bind(t).run();
}
const TURKUBOX_MAX_BYTES=15*1024*1024;
const turkuSearchKey=x=>String(x).toLocaleLowerCase('tr-TR').normalize('NFD').replace(/\p{M}/gu,'').replace(/ı/g,'i').trim();
function turkuLink(value){
 let u;try{u=new URL(String(value))}catch{fail('Geçerli HTTPS müzik bağlantısı gir.')}
 const allowed=['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be','trtdinle.com','www.trtdinle.com','radyo.trt.net.tr','yonradyo.com.tr','www.yonradyo.com.tr','open.spotify.com','music.apple.com','soundcloud.com'];
 check(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.href.length<=600&&allowed.includes(u.hostname),'YouTube, TRT Dinle, TRT Radyo, Yön Radyo, Spotify, Apple Music veya SoundCloud bağlantısı gir.');
 u.hash='';if(u.hostname==='youtu.be'){const id=u.pathname.split('/')[1];if(/^[A-Za-z0-9_-]{11}$/.test(id))return 'https://www.youtube.com/watch?v='+id}
 if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(u.hostname)&&/^[A-Za-z0-9_-]{11}$/.test(u.searchParams.get('v')||''))return 'https://www.youtube.com/watch?v='+u.searchParams.get('v');
 for(const k of [...u.searchParams.keys()])if(k.startsWith('utm_')||['si','feature','fbclid'].includes(k))u.searchParams.delete(k);
 return u.href;
}
function turkuTitle(value){const title=censorText(clean(value,120));check(title.length>=2,'Parçanın adını yaz.');return title}
function turkuAudioType(data){
 const a=new Uint8Array(data),txt=(at,n)=>String.fromCharCode(...a.slice(at,at+n));
 if(a.length<16)return null;
 if(txt(0,3)==='ID3'||a[0]===255&&(a[1]&224)===224)return 'audio/mpeg';
 if(txt(0,4)==='RIFF'&&txt(8,4)==='WAVE')return 'audio/wav';
 if(txt(0,4)==='OggS')return 'audio/ogg';
 if(txt(4,4)==='ftyp')return 'audio/mp4';
 if(a[0]===0x1a&&a[1]===0x45&&a[2]===0xdf&&a[3]===0xa3)return 'audio/webm';
 if(txt(0,4)==='fLaC')return 'audio/flac';
 return null;
}
const initialSongImports={"5fccaac0bf84ca96943e9686e6a340108b0918b9696460c45283f94407e14769":{"title":"Ahmet Kaya – Dışarda Kar Yağıyor","category":"song","bytes":6393683},"1a51a705d5497a4c2376153b6b67d3e718760eff8d9ffd467ab79ac496d0d939":{"title":"Barış Manço – Dönence","category":"song","bytes":5689671},"2b29e51e1845026f9f0a744ad699ffeb594f9a51e3fb6be49cd98b35816c8c9d":{"title":"Barış Manço – Zalim Sultan","category":"song","bytes":3088494},"5d5c3059bbf57b1d92aa6c2bb1ee4583434b881607c8bc192c53c3314b700b37":{"title":"Grup Yorum – Çav Bella","category":"song","bytes":2059869},"0cff37c7225da7082f3939d3cdfae5cb643fb557d3c3ebfea455138dd6c7b03f":{"title":"Grup Yorum – Denizim Ol","category":"song","bytes":5065510},"74fe0f417c2177ae38a6b0e8143cdd347886ad775a4c81435ca19d4134fce999":{"title":"Kardeş Türküler – Çeşmi Siyahım","category":"folk","bytes":4589433},"efdb4efa79a5c8d8e73e636144fe4cfa381c5662fed7e1cca5ecdf07d6159cb2":{"title":"Kardeş Türküler – Demme","category":"folk","bytes":5498949},"01e5e889056f084a3a4109265aebac2806badb069099b3f20306ab98037828a4":{"title":"Kardeş Türküler – Mavi Yüzük (Firuze)","category":"folk","bytes":3716738},"20936385a8fec5f3a2651a1712fd4170f8c3057d6a0db40dde9396975a733d35":{"title":"Kardeş Türküler – Ötme Bülbül","category":"folk","bytes":3418706},"a24ce8a528c81a5805135b4170e2cc1abefbe43b957bd23a9feb467ae251bc20":{"title":"Mahzuni Şerif – Merdo","category":"folk","bytes":9498685},"75d0788aede8e7a585705b50ee943c82b9973e434292dc9e53278c2fdecff6f0":{"title":"Türkü – Uzun Hava","category":"folk","bytes":5820920}};

const musicCategory=value=>['song','folk','mixed'].includes(value)?value:'mixed';
async function importApprovedSong(request,env){
 const secret=String(request.headers.get('X-Kahve-Import')||'');
 if(!env.TURKU_IMPORT_HASH||!(Number(env.TURKU_IMPORT_UNTIL)>Date.now())||!secret||await digest(secret)!==env.TURKU_IMPORT_HASH)fail('İçe aktarma kapalı.',403);
 if(request.method!=='POST')fail('Yalnız POST.',405);
 const hash=request.headers.get('X-Kahve-Song')||'',meta=Object.hasOwn(initialSongImports,hash)?initialSongImports[hash]:null;
 if(!meta||!env.BUCKET||!env.DB)fail('Dosya listede yok.',400);
 const id=hash.slice(0,32);
 const existing=await env.DB.prepare('SELECT * FROM turkubox_tracks WHERE id=?').bind(id).first();
 if(existing){const item=await env.BUCKET.get('turkubox/'+id);if(item)return json({ok:true,duplicate:true,title:existing.title,bytes:existing.bytes})}
 if(Number(request.headers.get('Content-Length')||0)>meta.bytes)fail('Boyut uyuşmuyor.',400);
 const reader=request.body?.getReader();check(reader,'Dosya eksik.');let parts=[],size=0;
 for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>meta.bytes){await reader.cancel();fail('Boyut uyuşmuyor.',400)}parts.push(part.value)}
 const buffer=await new Blob(parts).arrayBuffer();
 const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),x=>x.toString(16).padStart(2,'0')).join('');
 if(buffer.byteLength!==meta.bytes||actual!==hash||turkuAudioType(buffer)!=='audio/mpeg')fail('Dosya doğrulanamadı.',400);
 await env.BUCKET.put('turkubox/'+id,buffer,{httpMetadata:{contentType:'audio/mpeg'}});
 await env.DB.prepare("INSERT OR IGNORE INTO turkubox_tracks (id,kind,title,search_key,content_type,bytes,added_by,added_label,created,category) VALUES (?,'upload',?,?,?,?,?,?,?,?)").bind(id,meta.title,turkuSearchKey(meta.title),'audio/mpeg',meta.bytes,'system:seed','Platform sahibi',now(),meta.category).run();
 return json({ok:true,title:meta.title,bytes:meta.bytes});
}
function turkuTrack(row,identity){return {id:row.id,kind:row.kind,title:row.title,category:row.category||'mixed',url:row.url,bytes:row.bytes,contentType:row.content_type,addedBy:row.added_label,created:row.created,canRemove:row.added_by===identity.principal||identity.kind==='owner'}}
async function turkuBoxAction(env,identity,a,act){
 const db=env.DB,p=identity.principal,label=censorText(identity.label||'Platform sahibi');
 if(act==='turkubox-list'){
  const filter=['song','folk'].includes(a.category)?a.category:null;const q=turkuSearchKey(clean(a.query,100)),page=Math.max(0,Math.min(10000,Number.isInteger(a.page)?a.page:0)),pattern='%'+q.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join('%')+'%';
  const total=await db.prepare("SELECT COUNT(*) AS n FROM turkubox_tracks WHERE search_key LIKE ? ESCAPE '\\' AND (? IS NULL OR category=?)").bind(pattern,filter,filter).first();
  const rows=(await db.prepare("SELECT * FROM turkubox_tracks WHERE search_key LIKE ? ESCAPE '\\' AND (? IS NULL OR category=?) ORDER BY created DESC,id DESC LIMIT 40 OFFSET ?").bind(pattern,filter,filter,page*40).all()).results;
  const all=await db.prepare('SELECT COUNT(*) AS n FROM turkubox_tracks').bind().first();
  return json({tracks:rows.map(r=>turkuTrack(r,identity)),total:total.n,all:all.n,page,pageSize:40});
 }
 if(act==='turkubox-add'){
  const category=musicCategory(a.category);const title=turkuTitle(a.title),url=turkuLink(a.url);const prior=await db.prepare('SELECT * FROM turkubox_tracks WHERE url=?').bind(url).first();
  if(prior)return json({track:turkuTrack(prior,identity),duplicate:true});
  const id=random(16),t=now();
  const result=await db.prepare("INSERT OR IGNORE INTO turkubox_tracks (id,kind,title,search_key,url,added_by,added_label,created,category) SELECT ?,'link',?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM turkubox_tracks)<10000 AND (SELECT COUNT(*) FROM turkubox_tracks WHERE added_by=? AND created>?)<100").bind(id,title,turkuSearchKey(title+' '+label),url,p,label,t,category,p,t-86400000).run();
  if(!result.meta.changes){const r=await db.prepare('SELECT * FROM turkubox_tracks WHERE url=?').bind(url).first();if(r)return json({track:turkuTrack(r,identity),duplicate:true});fail('Günlük ekleme sınırı veya arşiv kapasitesi doldu.',429)}
  return json({track:turkuTrack({id,kind:'link',title,url,bytes:0,added_by:p,added_label:label,created:t,category},identity)});
 }
 if(act==='turkubox-audio'||act==='turkubox-remove'){
  const id=String(a.id||'');check(/^[0-9a-f]{32}$/.test(id),'Parça bulunamadı.');
  const r=await db.prepare('SELECT * FROM turkubox_tracks WHERE id=?').bind(id).first();if(!r)fail('Parça bulunamadı.',404);
  if(act==='turkubox-remove'){
   if(identity.kind!=='owner'&&r.added_by!==p)fail('Bu parçayı sadece ekleyen üye veya yönetici kaldırabilir.',403);
   if(r.kind==='upload'){if(!env.BUCKET)fail('Dosya deposu hazır değil.',503);await env.BUCKET.delete('turkubox/'+id)}
   await db.prepare('DELETE FROM turkubox_tracks WHERE id=?').bind(id).run();return json({ok:true});
  }
  check(r.kind==='upload','Bu parça yalnız bağlantı olarak kayıtlı.');if(!env.BUCKET)fail('Dosya deposu hazır değil.',503);
  const obj=await env.BUCKET.get('turkubox/'+id);if(!obj)fail('Ses dosyası bulunamadı.',404);
  return new Response(obj.body,{headers:{...headers,'Content-Type':r.content_type,'Content-Length':String(r.bytes),'Content-Disposition':'inline'}});
 }
 fail('İşlem bulunamadı.',404);
}
async function turkuBoxUpload(request,env,url){
 if(request.method!=='POST')fail('Yalnız POST kabul edilir.',405);
 if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)fail('Geçersiz istek kaynağı.',403);
 if(!env.BUCKET||!env.DB)fail('Dosya deposu hazır değil.',503);
 const identity=await accessIdentity(request,env,{accessPass:request.headers.get('X-Kahve-Access')||''});if(!identity)fail('Yalnız onaylı üyeler yükleyebilir.',403);
 const max=TURKUBOX_MAX_BYTES+65536;if(Number(request.headers.get('Content-Length')||0)>max)fail('Dosya en fazla 15 MB olabilir.',413);
 if(!request.headers.get('Content-Type')?.startsWith('multipart/form-data'))fail('Geçersiz dosya yüklemesi.');
 // Limit bytes before parsing even if a client omits Content-Length.
 const reader=request.body?.getReader();check(reader,'Dosya seç.');let chunks=[],size=0;
 for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>max){await reader.cancel();fail('Dosya en fazla 15 MB olabilir.',413)}chunks.push(part.value)}
 const form=await new Response(new Blob(chunks),{headers:{'Content-Type':request.headers.get('Content-Type')}}).formData();
 check(form.get('rights')==='yes','Paylaşma hakkının olduğunu onayla.');
 const file=form.get('file');check(file&&typeof file.arrayBuffer==='function'&&file.size>0&&file.size<=TURKUBOX_MAX_BYTES,'15 MB veya daha küçük bir ses dosyası seç.');
 const category=musicCategory(form.get('category'));const title=turkuTitle(form.get('title')),p=identity.principal,label=censorText(identity.label||'Platform sahibi'),id=random(16),t=now(),data=await file.arrayBuffer(),type=turkuAudioType(data);
 check(type,'MP3, M4A, WAV, OGG, FLAC veya WebM ses dosyası seç.');
 const counts=await env.DB.prepare("SELECT COUNT(*) AS n,SUM(CASE WHEN added_by=? THEN 1 ELSE 0 END) AS mine FROM turkubox_tracks WHERE kind='upload'").bind(p).first();
 if(counts.n>=2000||counts.mine>=100)fail('Yükleme sınırı doldu: üye başına 100, kulüp için 2000 dosya.',429);
 await env.BUCKET.put('turkubox/'+id,data,{httpMetadata:{contentType:type}});
 try{
  const r=await env.DB.prepare("INSERT INTO turkubox_tracks (id,kind,title,search_key,content_type,bytes,added_by,added_label,created,category) SELECT ?,'upload',?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM turkubox_tracks WHERE kind='upload')<2000 AND (SELECT COUNT(*) FROM turkubox_tracks WHERE kind='upload' AND added_by=?)<100").bind(id,title,turkuSearchKey(title+' '+label),type,file.size,p,label,t,category,p).run();
  if(!r.meta.changes)fail('Yükleme sınırı doldu.',429);
 }catch(e){await env.BUCKET.delete('turkubox/'+id);throw e}
 return json({track:turkuTrack({id,kind:'upload',title,url:null,bytes:file.size,content_type:type,added_by:p,added_label:label,created:t,category},identity)});
}
const effectSlots=['menu-click','tile-draw','tile-throw','card-deal','card-discard','turn','finish','result-win','result-loss','manual-1','manual-2','manual-3','manual-4'];
async function personalEffectTarget(env,identity,target){
 if(!target||target==='self')return identity.principal;
 if(identity.kind!=='owner')fail('Sadece kendi seslerini düzenleyebilirsin.',403);
 check(/^[0-9a-f]{24}$/.test(target),'Üye seç.');
 const row=await env.DB.prepare("SELECT id FROM access_grants WHERE id=? AND member_state='active' AND revoked_at IS NULL AND expires>?").bind(target,now()).first();
 if(!row)fail('Üye bulunamadı.',404);return 'guest:'+row.id;
}
const effectRows=async(env,p)=>(await env.DB.prepare('SELECT slot,label,content_type,bytes FROM personal_effects WHERE principal=?').bind(p).all()).results.map(r=>({slot:r.slot,label:r.label,contentType:r.content_type,bytes:r.bytes}));
async function personalEffectAction(env,identity,a,act){
 if(act==='effects-targets'){
  if(identity.kind!=='owner')fail('Yönetici yetkisi gerekli.',403);
  const rows=(await env.DB.prepare("SELECT id,label FROM access_grants WHERE member_state='active' AND revoked_at IS NULL AND expires>? ORDER BY label").bind(now()).all()).results;return json({members:rows});
 }
 const p=await personalEffectTarget(env,identity,a.target);
 if(act==='effects-list')return json({effects:await effectRows(env,p)});
 const slot=String(a.slot||'');check(effectSlots.includes(slot),'Ses türü geçersiz.');
 const row=await env.DB.prepare('SELECT * FROM personal_effects WHERE principal=? AND slot=?').bind(p,slot).first();
 if(act==='effects-delete'){
  if(row){await env.DB.prepare('DELETE FROM personal_effects WHERE principal=? AND slot=?').bind(p,slot).run();if(env.BUCKET)await env.BUCKET.delete(row.file_key)}
  return json({ok:true});
 }
 if(act==='effects-audio'){
  if(!row||!env.BUCKET)fail('Özel ses bulunamadı.',404);
  const obj=await env.BUCKET.get(row.file_key);if(!obj)fail('Özel ses bulunamadı.',404);
  return new Response(obj.body,{headers:{...headers,'Content-Type':row.content_type,'Content-Length':String(row.bytes)}});
 }
 fail('İşlem bulunamadı.',404);
}
async function personalEffectUpload(request,env,url){
 if(request.method!=='POST')fail('Yalnız POST.',405);
 if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)fail('Geçersiz istek kaynağı.',403);
 if(!env.BUCKET||!env.DB)fail('Dosya deposu hazır değil.',503);
 const identity=await accessIdentity(request,env,{accessPass:request.headers.get('X-Kahve-Access')||''});if(!identity)fail('Üye girişi gerekli.',403);
 if(!request.headers.get('Content-Type')?.startsWith('multipart/form-data'))fail('Geçersiz yükleme.',400);
 const max=2*1024*1024+65536,reader=request.body?.getReader();check(reader,'Ses dosyası seç.');
 let parts=[],size=0;for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>max){await reader.cancel();fail('Efekt en fazla 2 MB olabilir.',413)}parts.push(part.value)}
 const form=await new Response(new Blob(parts),{headers:{'Content-Type':request.headers.get('Content-Type')}}).formData();
 const p=await personalEffectTarget(env,identity,String(form.get('target')||'self')),slot=String(form.get('slot')||'');
 check(effectSlots.includes(slot),'Ses türü geçersiz.');
 const file=form.get('file'),label=censorText(clean(form.get('label'),50));
 check(label&&file&&typeof file.arrayBuffer==='function'&&file.size>0&&file.size<=2*1024*1024,'Ses adı ve en çok 2 MB dosya seç.');
 const data=await file.arrayBuffer(),type=turkuAudioType(data);check(type,'Geçerli ses dosyası seç.');
 const old=await env.DB.prepare('SELECT file_key FROM personal_effects WHERE principal=? AND slot=?').bind(p,slot).first();
 const key='personal-effects/'+random(16);
 await env.BUCKET.put(key,data,{httpMetadata:{contentType:type}});
 try{await env.DB.prepare('INSERT INTO personal_effects (principal,slot,label,file_key,content_type,bytes) VALUES (?,?,?,?,?,?) ON CONFLICT(principal,slot) DO UPDATE SET label=excluded.label,file_key=excluded.file_key,content_type=excluded.content_type,bytes=excluded.bytes').bind(p,slot,label,key,type,file.size).run()}catch(e){await env.BUCKET.delete(key);throw e}
 if(old)await env.BUCKET.delete(old.file_key);
 return json({ok:true,slot,label});
}
async function api(request,env,url){if(url.pathname==='/api/effects-upload')return personalEffectUpload(request,env,url);if(url.pathname==='/api/turkubox-import')return importApprovedSong(request,env);if(url.pathname==='/api/turkubox-upload')return turkuBoxUpload(request,env,url);if(request.method==='GET'&&url.pathname==='/api/health')return json({ok:true,storage:!!env.DB});check(request.method==='POST','Yalnız POST kabul edilir.');check(env.DB,'Sunucu veritabanı hazırlanıyor.');if(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)fail('Geçersiz istek kaynağı.',403);if(!request.headers.get('Content-Type')?.includes('application/json'))fail('Geçersiz istek.',400);let act=url.pathname.slice(5),bodyLimit=24000;if(act.startsWith('file-'))fail('Dosya paylaşımı kapatıldı.',410);check(Number(request.headers.get('Content-Length')||0)<bodyLimit,'İstek çok büyük.');let bodyText=await request.text();check(bodyText.length<bodyLimit,'İstek çok büyük.');let a=JSON.parse(bodyText),name=clean(a.name),id=clean(a.room,40).toLowerCase(),token=clean(a.token,70);
 if(act.startsWith('access-')||act.startsWith('admin-'))return json(await accessAction(request,env,a,act));
 const identity=await accessIdentity(request,env,a);if(!identity)fail('Yalnızca platform sahibinin onayladığı üyeler katılabilir.',403);if(identity.kind==='member')name=identity.label;name=censorText(name);if(act.startsWith('social-'))return json(await socialAction(env.DB,identity,a,act));if(act.startsWith('turkubox-'))return turkuBoxAction(env,identity,a,act);if(act.startsWith('effects-'))return personalEffectAction(env,identity,a,act);
 if(act==='profile-stats'){
  const sql="SELECT principal,MAX(label) AS label,SUM(points) AS points,10000+SUM(gp_delta) AS gp,COUNT(*) AS games,SUM(outcome='win') AS wins,SUM(outcome='loss') AS losses FROM player_game_results WHERE (substr(principal,1,6)='owner:' OR substr(principal,1,6)='guest:' AND EXISTS (SELECT 1 FROM access_grants WHERE id=substr(principal,7) AND member_state='active' AND revoked_at IS NULL AND expires>?)) GROUP BY principal ORDER BY gp DESC,wins DESC,games DESC,label ASC";
  const rows=(await env.DB.prepare(sql).bind(now()).all()).results;
  const own=rows.find(x=>x.principal===identity.principal);
  const games=(await env.DB.prepare("SELECT game_type AS game,SUM(points) AS points,COUNT(*) AS games,SUM(outcome='win') AS wins,SUM(outcome='loss') AS losses FROM player_game_results WHERE principal=? GROUP BY game_type").bind(identity.principal).all()).results;
  return json({own:own?{points:own.points,gp:own.gp,games:own.games,wins:own.wins,losses:own.losses}:{points:0,gp:DEFAULT_GP,games:0,wins:0,losses:0},games,leaderboard:rows.map(({principal,...x},i)=>({...x,rank:i+1,self:principal===identity.principal}))});
 }
 if(act==='profile-get'||act==='profile-save'){
  const key='avatar:'+identity.principal;
  if(act==='profile-save'){
   const photo=String(a.avatar||'');
   if(!photo)await env.DB.prepare('DELETE FROM club_settings WHERE key=?').bind(key).run();
   else{
    check(photo.length<=20000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo),'Geçersiz profil fotoğrafı.');
    const bytes=atob(photo.split(',')[1]);check(bytes.charCodeAt(0)===255&&bytes.charCodeAt(1)===216&&bytes.charCodeAt(bytes.length-2)===255&&bytes.charCodeAt(bytes.length-1)===217,'Geçersiz JPEG.');
    await env.DB.prepare('INSERT INTO club_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key,photo).run();
   }
  }
  const saved=await env.DB.prepare('SELECT value FROM club_settings WHERE key=?').bind(key).first();
  return json({avatar:saved?.value||null});
 }

 if(act==='lobby'){
  const rows=await env.DB.prepare("SELECT id,state,updated FROM rooms WHERE updated>? AND id<>? AND substr(id,1,6)<>'ffffca' ORDER BY updated DESC").bind(roomCutoff(),CHAT_ID).all();
  const tables=[];for(const row of rows.results){const r=JSON.parse(row.state);await refreshMembers(env.DB,r);const online=r.members.filter(m=>active(m));if(!online.length)continue;
   normalizeHoskinRoom(r);tables.push({id:r.id,name:r.name,type:r.type,...(r.type==='hoskin'?{mode:r.rules.mode}:{}),phase:r.game?.phase||'waiting',players:r.seats.map((id,i)=>{const m=online.find(m=>m.id===id);return m?{name:m.name,score:r.scores[i]}:null}),spectators:online.filter(m=>m.seat===null).length});
  }let chatRow=await env.DB.prepare('SELECT state FROM rooms WHERE id=?').bind(CHAT_ID).first(), count=0;if(chatRow){let r=JSON.parse(chatRow.state);await refreshMembers(env.DB,r);count=r.members.filter(m=>active(m)).length}return json({clubName:await clubName(env),gp:await accountGP(env.DB,identity.principal),limit:MAX_TABLES,activeCount:rows.results.length,tables,chatRoom:{id:CHAT_ID,count,limit:CHAT_LIMIT}});
 }
 if(act==='create'){
  check(name,'Adını yaz.');check(['batak','okey','hoskin','classic','tavla'].includes(a.type),'Oyun seç.');let id=random(12);while(id.startsWith(PRIVATE_PREFIX))id=random(12);let r={id,name:censorText(clean(a.title,40))||name+' masası',type:a.type,rules:a.type==='hoskin'?hoOptions(a.rules):{teams:a.type!=='tavla'&&a.rules?.teams===true,indicator:a.type==='classic'&&a.rules?.indicator===true,colored:a.type==='classic'&&a.rules?.colored===true,escalating:a.type==='okey'&&a.rules?.escalating===true,timed:a.type==='tavla'&&a.rules?.timed===true,seconds:[10,20,30,60,120].includes(Number(a.rules?.seconds))?Number(a.rules.seconds):30},owner:null,members:[],seats:Array(a.type==='tavla'?2:a.type==='hoskin'?hoOptions(a.rules).players:4).fill(null),scores:Array(a.type==='tavla'?2:a.type==='hoskin'?hoOptions(a.rules).players:4).fill(0),chat:[],game:null,signals:[],revision:0};if(['batak','okey'].includes(r.type)&&[9,11].includes(Number(a.rules?.hands)))r[r.type==='batak'?'batakHands':'okeyHands']=Number(a.rules.hands);normalizeTableRules(r);let m=joinRoom(r,name,'player',identity.principal);r.owner=m.id;const inserted=await env.DB.prepare("INSERT INTO rooms (id,revision,state,updated) SELECT ?,0,?,? WHERE (SELECT COUNT(*) FROM rooms WHERE updated>? AND id<>? AND substr(id,1,6)<>'ffffca')<?").bind(id,JSON.stringify(r),now(),roomCutoff(),CHAT_ID,MAX_TABLES).run();if(inserted.meta.changes!==1)fail(roomLimitMessage,409);await loadAvatars(env.DB,r);await loadGP(env.DB,r);return json({token:m.token,room:view(r,m)})
 }
 check(/^[a-f0-9]{24}$/.test(id),'Geçersiz davet bağlantısı.');
 if(act.startsWith('file-'))fail('Dosya paylaşımı kapatıldı.',410);
 if(act==='join'){
  check(name,'Adını yaz.');if(id===CHAT_ID){const r={id:CHAT_ID,name:'Muhabbet Odası',type:'chat',rules:null,owner:null,members:[],seats:[null,null,null,null],scores:[0,0,0,0],chat:[],game:null,signals:[],revision:0};await env.DB.prepare('INSERT OR IGNORE INTO rooms (id,revision,state,updated) VALUES (?,0,?,0)').bind(CHAT_ID,JSON.stringify(r)).run()}
  return json(await mutate(env.DB,id,async r=>{if(r.allowed&&!r.allowed.includes(identity.principal))fail('Bu özel odaya davetli değilsin.',403);if(r.type==='chat'&&!r.members.some(m=>active(m))){r.members=[];r.chat=[];r.signals=[];r.owner=null}let existing=r.members.find(m=>m.principal===identity.principal&&!m.left&&(m.token===token||m.seat!==null||active(m)));if(existing){existing.seen=now();manage(r);return {value:rr=>({token:existing.token,room:view(rr,existing)})}}let m=joinRoom(r,name,a.role,identity.principal);await loadAvatars(env.DB,r);await loadGP(env.DB,r);return {value:rr=>({token:m.token,room:view(rr,m)})}}))
 }
 return json(await mutate(env.DB,id,async r=>{
  if(r.allowed&&!r.allowed.includes(identity.principal))fail('Bu özel odaya davetli değilsin.',403);let m=member(r,token,identity.principal);if(r.type==='chat'&&!['state','chat','leave','voice','signal','react','voice-metrics','music-share','table-music-play','table-music-stop'].includes(act))fail('Muhabbet odasında yalnızca sohbet edilebilir.',403);let heartbeat=now()-m.seen>20000;let oldOwner=r.owner;const paceChanged=a.pacedBots===true&&!r.pacedBots;if(paceChanged)r.pacedBots=true;
  if(act==='state'){if(r.type==='chat'&&!active(m))fail('Muhabbet odasına yeniden katılmalısın.',401);if(heartbeat)m.seen=now();manage(r);let botsChanged=advanceBots(r);if(!heartbeat&&!botsChanged&&!paceChanged&&r.owner===oldOwner)return {readOnly:true,value:{room:view(r,m)}};m.seen=now();manage(r);return {value:rr=>({room:view(rr,m)})}}
  m.seen=now();manage(r);r.signals=r.signals.filter(s=>s.at>now()-120000).slice(-240);
  if(act==='chat'){let msg=clean(a.text,500);check(msg,'Mesaj boş.');addChat(r,m,censorText(msg))}
  else if(act==='table-music-play'){
   check(m.seat!==null||r.type==='chat','Masa müziğini yalnız oyuncular seçebilir.');
   check(!m.lastTableMusic||now()-m.lastTableMusic>=1000,'Biraz bekle.');
   let track;
   if(a.trackId){
    const id=String(a.trackId);check(/^[0-9a-f]{32}$/.test(id),'Parça bulunamadı.');
    const row=await env.DB.prepare('SELECT * FROM turkubox_tracks WHERE id=?').bind(id).first();check(row,'Parça bulunamadı.');
    if(row.kind==='upload')track={kind:'upload',trackId:row.id,title:row.title};
    else{const value=tableYoutubeId(row.url);check(value,'Ortak dinlemek için bir ses dosyası veya YouTube video bağlantısı seç.');track={kind:'youtube',value,title:row.title};}
   }else{
    const source=validatedMusic(a.provider,a.value);track={kind:source.provider,value:source.value,title:clean(a.title,120)|| (source.provider==='youtube'?'YouTube':'Radyo')};
   }
   m.lastTableMusic=now();r.tableMusic={...track,id:random(12),by:m.name,startedAt:now()};
  }
  else if(act==='table-music-stop'){check(m.seat!==null||r.type==='chat','Masa müziğini yalnız oyuncular durdurabilir.');r.tableMusic=null;}
  else if(act==='music-share'){const music=validatedMusic(a.provider,a.value);check(!m.lastMusic||now()-m.lastMusic>=5000,'Biraz bekle.');m.lastMusic=now();r.chat.push({id:random(6),name:m.name,text:'',at:now(),music});r.chat=r.chat.slice(-60)}
  else if(act==='leave'){if(m.seat!==null){r.seats[m.seat]=null;m.seat=null}m.left=true;m.voice=false;r.signals=r.signals.filter(s=>s.from!==m.id&&s.to!==m.id);if(r.type==='chat'&&!r.members.some(x=>active(x))){r.chat=[];r.signals=[];r.owner=null}manage(r);advanceBots(r);return {value:{left:true}}}
  else if(act==='seat'){takeSeat(r,m,Number(a.seat));}
  else if(act==='role'){check(r.owner===m.id,'Yönetici yetkisi gerekli.');let x=r.members.find(x=>x.id===a.member&&!x.left);check(x,'Katılımcı yok.');if(a.role==='spectator'){check(x.seat!==null,'Zaten seyirci.');r.seats[x.seat]=null;x.seat=null}else takeSeat(r,x,Number(a.seat));}
  else if(act==='turn-propose'){check(r.owner===m.id&&(!r.game||r.game.phase==='done'),'Süreyi el başlamadan önce masa yöneticisi önerir.');const seconds=Number(a.seconds);check(timedTable(r)?validTurnSeconds(seconds):[0,10,20,30,60,120].includes(seconds),'Geçersiz süre.');r.turnProposal={seconds,approved:[m.id]};}
  else if(act==='turn-set'){check(r.owner===m.id&&timedTable(r),'Yalnız masa yöneticisi süreyi değiştirebilir.');const seconds=Number(a.seconds);check(validTurnSeconds(seconds),'Süre 10–60 saniye olmalı.');r.rules={...r.rules,timed:true,seconds};delete r.turnProposal;if(r.game&&r.game.phase!=='done'){r.game.turnLimit=seconds;r.game.turnStartedAt=now();}}
  else if(act==='turn-vote'){check(m.seat!==null&&r.turnProposal&&(!r.game||r.game.phase==='done'),'Onay verilecek süre yok.');if(a.accept===true){if(!r.turnProposal.approved.includes(m.id))r.turnProposal.approved.push(m.id)}else r.turnProposal=null;}
  else if(act==='points-propose'){
   check(m.seat!==null&&(!r.game||r.game.phase==='done'),'Puan ayarını oyuncular el başlamadan önce önerebilir.');
   const stake=Number(a.stake),initial=r.type==='classic'?Number(a.initial):32,hands=['batak','okey'].includes(r.type)?Number(a.hands??(r.type==='batak'?r.batakHands:r.okeyHands)??9):9,target=r.type==='hoskin'?Number(a.target??r.rules.target??4550):4550;
   check(validGP(stake)&&validOkeyStart(initial)&&[9,11].includes(hands)&&[3550,4550,5550].includes(target),'GP 0–10000; Okey başlangıcı 1–999 arasında tam sayı olmalı.');
   if(['batak','okey','hoskin'].includes(r.type)&&r.game?.phase==='done'&&!r.game.matchRanking)fail('Maç ayarları maç bitene kadar değiştirilemez.');
   r.pointsProposal={stake,initial,hands,target,approved:[m.id]};
  }
  else if(act==='points-vote'){
   check(m.seat!==null&&r.pointsProposal&&(!r.game||r.game.phase==='done'),'Onay bekleyen puan ayarı yok.');
   if(a.accept===true){if(!r.pointsProposal.approved.includes(m.id))r.pointsProposal.approved.push(m.id)}else r.pointsProposal=null;
  }
  else if(act==='start'){check(r.owner===m.id,'Yalnız yönetici başlatabilir.');check(!r.game||r.game.phase==='done','Oyun zaten başladı.');
  if(r.pointsProposal)check(r.seats.every(id=>{const x=r.members.find(m=>m.id===id);return !active(x)||r.pointsProposal.approved.includes(x.id)}),'Puan ayarını bütün oyuncular onaylamalı.');
  if(r.turnProposal)check(r.seats.every(id=>{let x=r.members.find(m=>m.id===id);return !active(x)||r.turnProposal.approved.includes(x.id)}),'Süre önerisini bütün oyuncular onaylamalı.');r.autoBots=a.autoBots===true;r.pacedBots=a.pacedBots===true;check(r.autoBots?r.seats.some(id=>active(r.members.find(x=>x.id===id))):r.seats.every(id=>active(r.members.find(x=>x.id===id))),'Oyuncular hazır olmalı veya robotları etkinleştir.');if(r.game?.scoreEntries)await persistScores(env.DB,r);
  if(r.pointsProposal){
   if(['batak','okey','hoskin'].includes(r.type)&&r.game?.round>0&&r.game.phase==='done'&&!r.game.matchRanking)fail('Maç ayarları maç bitene kadar değiştirilemez.');
   r.gpStake=r.pointsProposal.stake;
   if(r.type==='batak')r.batakHands=r.pointsProposal.hands;if(r.type==='okey')r.okeyHands=r.pointsProposal.hands;if(r.type==='hoskin')r.rules.target=r.pointsProposal.target??r.rules.target;
if(r.type==='classic'&&(r.okeyStart??32)!==r.pointsProposal.initial){r.okeyStart=r.pointsProposal.initial;r.scores=r.seats.map(()=>r.okeyStart)}delete r.pointsProposal;}
  r.gpStake??=DEFAULT_GP_GAME;r.okeyStart??=32;r.batakHands??=9;r.okeyHands??=9;
  if(r.type==='hoskin')normalizeHoskinRoom(r);
  if(r.type==='hoskin'&&![3550,4550,5550].includes(r.rules.target))r.rules.target=4550;
  if(r.game?.matchRanking||r.game?.matchWinner!==undefined||r.type==='classic'&&r.scores.some(n=>n===0)){r.scores=r.seats.map(()=>r.type==='classic'?r.okeyStart:0);r.game=null}r.game=newGame(r.type,(r.game?.round??0)+1,r.rules);r.game.gpStake=r.gpStake;if(r.type==='batak')r.game.matchHands=r.batakHands;if(r.type==='okey')r.game.matchHands=r.okeyHands;r.game.scoreEntries=r.seats.flatMap((id,i)=>{const x=r.members.find(m=>m.id===id);return active(x)&&x.principal?[{principal:x.principal,label:x.name,seat:i}]:[]});
  r.game.startedAt=now();r.game.turnStartedAt=now();r.game.lastActionAt=now();r.game.turnMs=r.seats.map(()=>0);r.game.turnLimit=r.turnProposal?.seconds??(r.rules?.timed?r.rules.seconds:0);if(r.game.indicatorHolder>=0){r.game.indicatorDelta=r.seats.map((_,i)=>i===r.game.indicatorHolder?0:-1);r.scores=r.scores.map((v,i)=>v+r.game.indicatorDelta[i]);}}
  else if(act==='play'){if(r.pacedBots&&['batak','hoskin'].includes(r.game?.type)&&r.game.phase==='play'&&now()<(r.game.trickRevealUntil||0))fail('El gösteriliyor; biraz bekle.',409);if(turnExpired(r.game)){advanceBots(r);return {value:rr=>({room:view(rr,m)})}}check(m.seat!==null&&r.seats[m.seat]===m.id,'Oyuncu değilsin.');let wasDone=r.game?.phase==='done';timedAction(r.game,m.seat,a.action??{});if(!wasDone&&r.game.phase==='done'){finishScore(r)}}
  else if(act==='ho-adjust'){check(r.owner===m.id&&r.type==='hoskin'&&r.game?.phase==='done','Yalnız masa yöneticisi el bitince puan düzeltebilir.');let delta=a.delta;check(Array.isArray(delta)&&delta.length===r.seats.length&&delta.every(n=>Number.isInteger(n)&&Math.abs(n)<=20000),'Geçersiz puan.');if(r.rules.teams)check(delta[0]===delta[2]&&delta[1]===delta[3],'Eşlerin puanı aynı olmalı.');r.scores=r.scores.map((s,i)=>s-r.game.delta[i]+delta[i]);r.game.delta=delta;r.game.adjusted=true;markHoWinner(r);snapshotScores(r)}
  else if(act==='react'){
 const emoji=String(a.emoji||''),kind=String(a.kind||'general');
 const general=['😜','😂','😎','😡','👏','👌','🤫','😴','🏆','😭','🤦','🤔','☕','🍵','🧿','🍀','❤️','🎉','🙌','👍','🤣','😏','😅','😇','🤩','🥳','🔥'];
 const cheers=['👏','🎉','🏆','🙌','👍','❤️','🥳'];
 check(['general','congrats','nudge','patakla'].includes(kind),'Geçersiz tepki.');
 check(!m.lastReaction||now()-m.lastReaction>=2000,'Biraz bekle.');
 let target=null,targetName=null;
 if(kind==='nudge'){
  const g=r.game;check(r.type!=='chat'&&g&&g.phase!=='done'&&m.seat!==null&&g.turn!==m.seat,'Sadece sırası başka oyuncuda olan masada kullanılabilir.');
  const player=r.members.find(x=>x.id===r.seats[g.turn]&&active(x));check(player&&player.id!==m.id,'Bu sırada gerçek bir oyuncu yok.');
  check(g.turnStartedAt&&now()-g.turnStartedAt>=6000,'Biraz sabret; altı saniye sonra hatırlatabilirsin.');
  const key=[g.round,g.turn,g.turnStartedAt].join(':');check(r.lastNudgeKey!==key,'Bu sıra için zaten hatırlatıldı.');r.lastNudgeKey=key;
  check(emoji==='🥊','Geçersiz tepki.');target=player.id;targetName=player.name;
 }else if(kind==='patakla'){
  check(r.type!=='chat'&&r.game&&m.seat!==null&&r.seats[m.seat]===m.id,'Şaka yalnız masada oturan oyuncular içindir.');
  check(emoji==='✋','Geçersiz şaka.');
  check(!m.lastPatakla||now()-m.lastPatakla>=8000,'Biraz bekle; şaka sekiz saniyede bir gönderilebilir.');
  const player=r.members.find(x=>x.id===a.target&&x.id!==m.id&&x.seat!==null&&r.seats[x.seat]===x.id&&active(x));
  const robot=typeof a.target==='string'&&/^robot-[0-3]$/.test(a.target)?Number(a.target.slice(6)):-1;
  const botOK=r.autoBots&&robot>=0&&robot<r.seats.length&&robot!==m.seat&&!r.members.some(x=>x.id===r.seats[robot]&&active(x));
  check(player||botOK,'Şaka gönderilecek oyuncu bu masada değil.');
  target=player?.id||('robot-'+robot);targetName=player?.name||('Robot '+(robot+1));
  check(!(r.reactions||[]).some(x=>x.kind==='patakla'&&x.target===target&&now()-x.at<5000),'Oyuncuya biraz mola ver.');
  m.lastPatakla=now();
 }else if(kind==='congrats'){
  check(cheers.includes(emoji),'Geçersiz tebrik.');const player=r.members.find(x=>x.id===a.target&&x.id!==m.id&&active(x)&&x.seat!==null);check(player,'Tebrik edilecek oyuncu masada değil.');target=player.id;targetName=player.name;
 }else {check(general.includes(emoji),'Geçersiz emoji.');if(a.target){const player=r.members.find(x=>x.id===a.target&&x.id!==m.id&&active(x)&&x.seat!==null);check(player,'Tepki gönderilecek oyuncu masada değil.');target=player.id;targetName=player.name}}
 m.lastReaction=now();r.reactions=[...(r.reactions||[]).filter(x=>x.at>now()-6000),{id:random(6),from:m.id,name:m.name,emoji,kind,target,targetName,at:now()}].slice(-12);
 }
  else if(act==='voice-metrics'){check(m.voice,'Sesli sohbet açık değil.');let ms=Number(a.ms),since=m.lastMetric||m.voiceSince||now();check(Number.isFinite(ms)&&ms>=0,'Geçersiz süre.');m.speechMs=(m.speechMs||0)+Math.min(Math.round(ms),Math.max(0,now()-since),15000);m.lastMetric=now();}
  else if(act==='voice'){if(a.enabled===true&&!m.voice){m.voiceSince=now();m.lastMetric=now()}else if(a.enabled!==true&&m.voice){m.voiceTotal=(m.voiceTotal||0)+(m.voiceSince?now()-m.voiceSince:0);m.voiceSince=null;}m.voice=a.enabled===true;if(!m.voice)r.signals=r.signals.filter(s=>s.from!==m.id&&s.to!==m.id)}
  else if(act==='signal'){let recipient=r.members.find(x=>x.id===a.to&&!x.left);check(m.voice&&active(recipient)&&recipient.voice,'Sesli katılım kapalı.');check(['offer','answer','ice'].includes(a.kind),'Geçersiz sinyal.');check(JSON.stringify(a.data).length<12000,'Sinyal çok büyük.');r.signals.push({id:random(8),from:m.id,to:recipient.id,kind:a.kind,data:a.data,at:now()});}
  else fail('İşlem bulunamadı.',404);
  if(!r.pacedBots)advanceBots(r);return {value:rr=>({room:view(rr,m)})};
 }));
}
const manifest={id:'/',orientation:'any',lang:'tr',name:'Kahve Zamanı',short_name:'Kahve Zamanı',start_url:'/',scope:'/',display:'standalone',background_color:'#1b1511',theme_color:'#2e2118',icons:[{src:'/icon-192.png',sizes:'192x192',type:'image/png'},{src:'/icon-512.png',sizes:'512x512',type:'image/png'}]};
export default {async fetch(request,env){try{const url=new URL(request.url);if(url.pathname==='/private-backup/KAHVE_ZAMANI_V2_ONLINE_20261229.zip'){
 if(request.method!=='GET')return json({error:'Yalnız GET.'},405);const key=request.headers.get('X-Kahve-Backup-Key')||'';const validTime=Number(env.BACKUP_DOWNLOAD_UNTIL)>Date.now();const expected=String(env.BACKUP_DOWNLOAD_HASH||'');const actual=/^[a-f0-9]{48}$/.test(key)?await digest(key):'';if(!validTime||!expected||actual!==expected)return json({error:'İndirme anahtarı geçersiz veya süre doldu.'},403);if(!assets.backupZip)return json({error:'Bu dağıtımda özel yedek bulunmuyor.'},404);let bytes=Uint8Array.from(atob(assets.backupZip),x=>x.charCodeAt(0));return new Response(bytes,{headers:{...headers,'Content-Type':'application/zip','Content-Disposition':'attachment; filename="KAHVE_ZAMANI_V2_ONLINE_20261229.zip"','Content-Length':String(bytes.length)}})}if(url.pathname.startsWith('/api/'))return await api(request,env,url);if(/^\/game-music\/(?:lounge|folk)\.mp3$/.test(url.pathname)){const track=assets.music[url.pathname.split('/').pop().replace('.mp3','')];return musicResponse(request,track)}if(/^\/game-sounds\/(?:tile-draw|tile-discard|card-draw|card-discard|open|finish|bam|wow|ooo|aaa|oley|sip|auction-tension|card-shuffle)\.wav$/.test(url.pathname)){const sound=assets.sounds[url.pathname.split('/').pop().replace('.wav','')];return new Response(Uint8Array.from(atob(sound),c=>c.charCodeAt(0)),{headers:{'Content-Type':'audio/wav','Cache-Control':'public,max-age=86400','X-Content-Type-Options':'nosniff'}})}if(url.pathname==='/cafe.webp'&&!assets.cafe)return new Response(null,{status:404});if(url.pathname==='/cafe.webp')return new Response(Uint8Array.from(atob(assets.cafe),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/webp','Cache-Control':'public,max-age=86400','X-Content-Type-Options':'nosniff'}});if(url.pathname==='/card-art.png')return new Response(Uint8Array.from(atob(assets.cardArt),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png','Cache-Control':'public,max-age=86400'}});if(url.pathname==='/app.js')return new Response(assets.js,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});if(url.pathname==='/styles.css')return new Response(assets.css,{headers:{...headers,'Content-Type':'text/css; charset=utf-8'}});if(url.pathname==='/manifest.webmanifest')return new Response(JSON.stringify({...manifest,icons:manifest.icons.filter(icon=>assets.icon512||icon.sizes!=='512x512'),name:await clubName(env),short_name:await clubName(env)}),{headers:{'Content-Type':'application/manifest+json'}});if(url.pathname==='/sw.js')return new Response("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',()=>{});",{headers:{...headers,'Content-Type':'text/javascript'}});if(url.pathname==='/icon-512.png'&&!assets.icon512)return new Response(null,{status:404});if(url.pathname==='/icon-192.png'||url.pathname==='/icon-512.png'){let b=Uint8Array.from(atob(assets[url.pathname.includes('192')?'icon192':'icon512']),x=>x.charCodeAt(0));return new Response(b,{headers:{'Content-Type':'image/png','Cache-Control':'public,max-age=300'}})}return new Response(assets.html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob: https:; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://radiomixer.net; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"}})}catch(e){if(e.status)return json({error:e.message},e.status);console.error(e);return json({error:'Sunucuda bir sorun oluştu. Biraz sonra tekrar dene.'},500)}}}
