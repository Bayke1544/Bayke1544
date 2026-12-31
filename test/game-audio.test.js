import test from 'node:test';
import assert from 'node:assert/strict';
import {gameSoundPlan,countdownCue} from '../worker/game-audio.js';
const wrap=(g,seat=0,id='table')=>({id,seat,game:{type:'okey',round:1,startedAt:1000,phase:'play',turn:0,turnStartedAt:1000,turnLimit:20,...g}});
test('accepted Okey draws and discards make distinct sounds; polling duplicates are silent',()=>{
 const a=wrap({soundSeq:2}),b=wrap({soundSeq:3,soundEvents:[{seq:3,kind:'draw'}]});
 assert.deepEqual(gameSoundPlan(a,b),['tile-draw']);
 assert.deepEqual(gameSoundPlan(b,b),[]);
 assert.deepEqual(gameSoundPlan(b,wrap({soundSeq:4,turn:1,soundEvents:[{seq:4,kind:'discard',turnChanged:true}]})),['tile-throw','turn']);
 assert.deepEqual(gameSoundPlan(null,b),[]);
});
test('card dealing and playing, new turn, no historical sounds on joining',()=>{
 const a=wrap({type:'batak'}),b=wrap({type:'batak',round:2,startedAt:5000});
 assert.deepEqual(gameSoundPlan(a,b),['card-deal']);
 assert.deepEqual(gameSoundPlan(b,wrap({type:'batak',round:2,startedAt:5000,soundSeq:1,turn:1,soundEvents:[{seq:1,kind:'play',turnChanged:true}]})),['card-discard','turn']);
 assert.deepEqual(gameSoundPlan(b,{...a,id:'other'}),[]);
});
test('countdown is local to active player, last ten seconds only, and stable per second',()=>{
 const a=wrap({});
 assert.equal(countdownCue(a,10000),null);
 assert.equal(countdownCue(a,11000).seconds,10);
 assert.equal(countdownCue(a,11500).key,countdownCue(a,11000).key);
 assert.equal(countdownCue(a,18000).seconds,3);
 assert.equal(countdownCue(a,21000),null);
 assert.equal(countdownCue(wrap({},1),18000),null);
 assert.equal(countdownCue(wrap({turnLimit:0}),18000),null);
 assert.equal(countdownCue(wrap({phase:'done'}),18000),null);
});
test('all four bot actions can be coalesced without duplicate sounds',()=>{
 const a=wrap({soundSeq:1}),b=wrap({soundSeq:5,soundEvents:[{seq:2,kind:'draw'},{seq:3,kind:'discard',turnChanged:true},{seq:4,kind:'draw'},{seq:5,kind:'discard',turnChanged:true}]});
 assert.deepEqual(gameSoundPlan(a,b),['tile-draw','tile-throw','turn']);
});
test('all four shipped sound assets are playable waveform files from the Worker',async()=>{
 const {default:worker}=await import('../dist/server/index.js');
 for(const name of ['tile-draw','tile-discard','card-draw','card-discard','open','finish','bam','wow','ooo','aaa','oley','sip','auction-tension','card-shuffle']){
  const res=await worker.fetch(new Request('https://kahve.test/game-sounds/'+name+'.wav'),{});
  assert.equal(res.status,200);assert.equal(res.headers.get('Content-Type'),'audio/wav');
  const bytes=Buffer.from(await res.arrayBuffer());assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.equal(bytes.subarray(8,12).toString(),'WAVE');assert.ok(bytes.length>1000);
 }
});
test('each player may independently mute stone, card, turn and timer sounds',async()=>{
 const {effectAllowed}=await import('../worker/game-audio.js');
 const p={master:true,tile:false,card:true,turn:true,timer:false};
 assert.equal(effectAllowed('tile-draw',p),false);
 assert.equal(effectAllowed('tile-discard',p),false);
 assert.equal(effectAllowed('card-draw',p),true);
 assert.equal(effectAllowed('card-discard',p),true);
 assert.equal(effectAllowed('turn',p),true);
 assert.equal(effectAllowed('urgent',p),false);
 assert.equal(effectAllowed('card-draw',{...p,master:false}),false);
});
test('original background loops are selectable independently, stop outside active games and never overlap custom music',async()=>{
 const {backgroundTrack}=await import('../worker/game-audio.js'),a={...wrap({}),type:'okey'};
 assert.equal(backgroundTrack(a,'default',false,false),'/game-music/lounge.mp3');
 assert.equal(backgroundTrack(a,'folk',false,false),'/game-music/folk.mp3');
 assert.equal(backgroundTrack(a,'off',false,false),null);
 assert.equal(backgroundTrack(a,'custom',false,false),null);
 assert.equal(backgroundTrack(a,'default',false,true),null);
 assert.equal(backgroundTrack(a,'folk',true,false),null);
 assert.equal(backgroundTrack({...a,game:{phase:'done'}},'folk',false,false),null);
 assert.equal(backgroundTrack({...a,type:'chat'},'folk',false,false),null);
 assert.equal(backgroundTrack(null,'default',false,false),null);
});
test('both original melody assets support whole and partial audio requests',async()=>{
 const {default:worker}=await import('../dist/server/index.js');
 for(const name of ['lounge','folk']){
  const url='https://kahve.test/game-music/'+name+'.mp3';
  const whole=await worker.fetch(new Request(url),{}),data=Buffer.from(await whole.arrayBuffer());
  assert.equal(whole.status,200);assert.equal(whole.headers.get('Content-Type'),'audio/mpeg');assert.ok(data.length>300000);
  const part=await worker.fetch(new Request(url,{headers:{Range:'bytes=0-99'}}),{});
  assert.equal(part.status,206);assert.equal(part.headers.get('Content-Range'),'bytes 0-99/'+data.length);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()),data.subarray(0,100));
  const head=await worker.fetch(new Request(url,{method:'HEAD'}),{});assert.equal(+head.headers.get('Content-Length'),data.length);
 }
});
test('opening and completing a hand triggers one celebratory cue without replaying on repeated polls',()=>{
 const a=wrap({soundSeq:4}),b=wrap({soundSeq:5,soundEvents:[{seq:5,kind:'open',seat:0}]});
 assert.deepEqual(gameSoundPlan(a,b),['open','tile-discard']);
 assert.deepEqual(gameSoundPlan(b,b),[]);
 assert.deepEqual(gameSoundPlan(b,wrap({soundSeq:6,phase:'done',soundEvents:[{seq:6,kind:'discard'}]})),['tile-throw','finish']);
});
test('celebration and joke sounds can be switched off individually',async()=>{
 const {effectAllowed}=await import('../worker/game-audio.js');
 const p={master:true,celebration:false,reaction:false};
 assert.equal(effectAllowed('open',p),false);assert.equal(effectAllowed('finish',p),false);assert.equal(effectAllowed('bam',p),false);assert.equal(effectAllowed('turn',p),true);
});
test('Hoşkin deals, auction, ready, pass, confirm, burial draw and throw emit distinct cues once',()=>{
 const a=wrap({type:'hoskin',phase:'prebid',soundSeq:0});
 assert.deepEqual(gameSoundPlan(a,wrap({type:'hoskin',phase:'prebid',round:2,startedAt:2000})),['card-deal']);
 const b=wrap({type:'hoskin',phase:'bid',soundSeq:1,soundEvents:[{seq:1,kind:'calc-ready'}]});
 assert.deepEqual(gameSoundPlan(a,b),['ho-ready','ho-auction']);
 const c=wrap({type:'hoskin',phase:'bid-confirm',soundSeq:2,soundEvents:[{seq:2,kind:'bid',pass:true}]});
 assert.deepEqual(gameSoundPlan(b,c),['bid-pass']);
 const d=wrap({type:'hoskin',phase:'start-confirm',soundSeq:3,soundEvents:[{seq:3,kind:'confirm-bid'}]});
 assert.deepEqual(gameSoundPlan(c,d),['bid-final']);
 const e=wrap({type:'hoskin',phase:'bury-select',soundSeq:4,soundEvents:[{seq:4,kind:'bury-take'}]});
 assert.deepEqual(gameSoundPlan(d,e),['card-draw']);
 const f=wrap({type:'hoskin',phase:'play',soundSeq:5,soundEvents:[{seq:5,kind:'bury'}]});
 assert.deepEqual(gameSoundPlan(e,f),['ho-ready']);
 const h=wrap({type:'hoskin',phase:'play',soundSeq:6,soundEvents:[{seq:6,kind:'play'}]});
 assert.deepEqual(gameSoundPlan(f,h),['card-discard']);assert.deepEqual(gameSoundPlan(h,h),[]);
});

test('each accepted Hoşkin raise has its own impact cue, never replayed on polling',()=>{
 const a=wrap({type:'hoskin',phase:'bid',soundSeq:1});
 const b=wrap({type:'hoskin',phase:'bid',soundSeq:3,soundEvents:[{seq:2,kind:'bid',seat:0,bid:550,raise:0},{seq:3,kind:'bid',seat:1,bid:650,raise:100}]});
 assert.deepEqual(gameSoundPlan(a,b),['ho-bid','ho-bid']);assert.deepEqual(gameSoundPlan(b,b),[]);
});

test('all games use their actual winning and losing outcomes for vocal feedback',()=>{
 for(const type of ['tavla','okey','classic','batak','hoskin']){
 const a=wrap({type}),b=wrap({type,phase:'done',outcomes:['win','loss']});
 assert.deepEqual(gameSoundPlan(a,b),['result-win']);
 assert.deepEqual(gameSoundPlan({...a,seat:1},{...b,seat:1}),['result-loss']);
 }
});
test('auction sounds distinguish raises, completed pass and final confirmation in both games',()=>{
 for(const type of ['batak','hoskin']){
  const a=wrap({type,phase:'bid',soundSeq:1}),b=wrap({type,phase:'bid-confirm',soundSeq:3,soundEvents:[{seq:2,kind:'bid',bid:650},{seq:3,kind:'bid',pass:true}]});
  assert.deepEqual(gameSoundPlan(a,b),['ho-bid','bid-pass']);
  const c=wrap({type,phase:'trump',soundSeq:4,soundEvents:[{seq:4,kind:'confirm-bid'}]});
  assert.deepEqual(gameSoundPlan(b,c),['bid-final']);
 }
});

test('Temporary skip and all-done auction emit distinct pass and final cues',()=>{
 const a={id:'r',seat:0,game:{type:'hoskin',round:1,phase:'bid',turn:0,soundSeq:1}};
 const b={...a,game:{...a.game,turn:1,soundSeq:2,soundEvents:[{seq:2,kind:'bid-pass',pass:true,temporary:true}]}};
 assert(gameSoundPlan(a,b).includes('auction-skip'));assert(!gameSoundPlan(a,b).includes('bid-pass'));assert(!gameSoundPlan(a,b).includes('bid-final'));
 const c={...b,game:{...b.game,phase:'start-confirm',soundSeq:3,soundEvents:[{seq:3,kind:'bid',pass:true,complete:true,auctionFinal:true}]}};
 assert(gameSoundPlan(b,c).includes('bid-final'));
});

test('auction music stays on one loop across bid turns then stops on exit, mute or app hide',async()=>{
 const {auctionAudioKey,effectAllowed}=await import('../worker/game-audio.js');
 const prefs={master:true,card:true,auction:true},a=wrap({type:'hoskin',phase:'bid',turn:0});
 const key=auctionAudioKey(a,'table',false,prefs);assert.ok(key);
 assert.equal(auctionAudioKey({...a,game:{...a.game,turn:1,bid:650}},'table',false,prefs),key);
 for(const phase of ['prebid','start-confirm','trump','play','done'])assert.equal(auctionAudioKey({...a,game:{...a.game,phase}},'table',false,prefs),'');
 assert.equal(auctionAudioKey(a,'table',true,prefs),'');assert.equal(auctionAudioKey(a,'chat',false,prefs),'');assert.equal(auctionAudioKey(null,'table',false,prefs),'');
 assert.equal(auctionAudioKey(a,'table',false,{...prefs,auction:false}),'');
 assert.ok(effectAllowed('menu-click',{master:true}));assert.equal(effectAllowed('menu-click',{master:true,menu:false}),false);
});

test('dice-only mode allows exactly the dice cue, with music and voice outside the effect gate',async()=>{
 const {effectAllowed,effectPreset,effectPreferences}=await import('../worker/game-audio.js');
 const all=['dice-roll','checker-slide','tile-deal','tile-draw','tile-discard','tile-throw','tile-slide','card-deal','card-shuffle','card-draw','card-discard','ho-bid','ho-ready','auction-skip','auction-tension','bid-pass','bid-final','turn','tick','urgent','open','finish','result-win','result-loss','bam','sip','menu-click','manual-1','manual-2','manual-3','manual-4'];
 const dice={master:true,...effectPreset(true)},none={master:true,...effectPreset(false)};
 assert.deepEqual(all.filter(k=>effectAllowed(k,dice)),['dice-roll']);
 assert.deepEqual(all.filter(k=>effectAllowed(k,none)),[]);
 assert.equal(Object.keys(effectPreset(true)).length,effectPreferences.length);
 assert.equal(effectAllowed('dice-roll',{...dice,master:false}),false);
});
test('deal, draw, discard, dice and checker preferences are independent and existing settings migrate',async()=>{
 const {effectAllowed,readEffectPreferences}=await import('../worker/game-audio.js');
 const storage=new Map([['tile','off'],['card','off'],['dice','on'],['cardDeal','on'],['manual','off']]);
 const prefs={master:true,...readEffectPreferences(k=>storage.get(k))};
 assert.equal(effectAllowed('dice-roll',prefs),true);
 assert.equal(effectAllowed('tile-draw',prefs),false);
 assert.equal(effectAllowed('checker-slide',prefs),false);
 assert.equal(effectAllowed('card-deal',prefs),true);
 assert.equal(effectAllowed('card-shuffle',prefs),true);
 assert.equal(effectAllowed('card-draw',prefs),false);
 assert.equal(effectAllowed('card-discard',prefs),false);
 assert.equal(effectAllowed('manual-1',prefs),false);
 assert.equal(effectAllowed('auction-tension',prefs),false);
 for(const [k,v] of Object.entries(prefs))if(k!=='master')storage.set(k,v?'on':'off');
 assert.deepEqual(readEffectPreferences(k=>storage.get(k)),Object.fromEntries(Object.entries(prefs).filter(([k])=>k!=='master')));
});
test('tavla roll and checker moves use separate event cues',()=>{
 const a=wrap({type:'tavla',soundSeq:0}),b=wrap({type:'tavla',soundSeq:2,soundEvents:[{seq:1,kind:'roll'},{seq:2,kind:'move'}]});
 assert.deepEqual(gameSoundPlan(a,b),['dice-roll','checker-slide']);
});
test('card sound split does not disable auction sounds unless its own switch is off',async()=>{
 const {effectAllowed,auctionAudioKey}=await import('../worker/game-audio.js');
 const p={master:true,cardDeal:false,cardDraw:false,cardDiscard:false,auction:true};
 assert.equal(effectAllowed('card-discard',p),false);
 assert.equal(effectAllowed('ho-bid',p),true);
 assert.ok(auctionAudioKey(wrap({type:'batak',phase:'bid'}),'table',false,p));
 assert.equal(auctionAudioKey(wrap({type:'batak',phase:'bid'}),'table',false,{...p,auction:false}),'');
});
