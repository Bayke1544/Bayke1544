import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync('worker/client.js','utf8');
const code=src.slice(src.indexOf('function sortedCardGroups'),src.indexOf('function okeyControls'));
test('card grouping preserves all IDs, ranks descend and trump can be first',()=>{
 const g={type:'batak',hand:[1,26,10,12,15,39,3,38,25,41,11,18,40],trump:1,turn:0,phase:'bid',legal:[],bid:6,bidder:1,bids:[5,6,null,null],passed:[false,false,false,false]};
 const ctx=vm.createContext({room:{seat:0,seats:[{name:'Oyuncu'},{name:'Robot 1'},{name:'Robot 2'},{name:'Robot 3'}]},g,esc:String,card:c=>'<i>'+c+'</i>',hoCard:c=>'<i>'+c+'</i>'});
 vm.runInContext(code,ctx);
 const groups=JSON.parse(vm.runInContext('JSON.stringify(sortedCardGroups(g))',ctx));
 assert.deepEqual(groups.map(x=>x.suit),[0,1,3,2]);
 assert.deepEqual(groups[0].cards,[12,11,10,3,1]);
 assert.deepEqual(groups.flatMap(x=>x.cards).sort((a,b)=>a-b),[...g.hand].sort((a,b)=>a-b));
 assert.equal(vm.runInContext('sortedCardGroups(g,"trump")[0].suit',ctx),1);
 const markup=vm.runInContext('batakControls(g)',ctx);
 assert(markup.includes('data-bid="7"'));assert(!markup.includes('data-bid="6"'));assert(markup.includes('data-bid="0"'));assert(markup.includes('SIRA SENDE'));
});
test('Batak suit group opens as a two-times fan, with only legal cards enabled for actual play',()=>{
 const g={type:'batak',hand:[1,5,11,16],turn:0,phase:'play',legal:[1,11],trump:0};
 const r={seat:0,game:g};let html='',closed=0;
 const ctx=vm.createContext({room:r,g,esc:String,card:(c,click,disabled)=>'<button type="button" '+(click?'data-card="'+c+'"':'')+(disabled?' disabled':'')+'>'+c+'</button>',hoCard:String,dialog:s=>html=s,closeDialog:()=>closed++,$:()=>({}),dc:{querySelectorAll:()=>[]},busy:false});
 vm.runInContext(code,ctx);
 const compact=vm.runInContext('cardHand(g)',ctx);
 assert.match(compact,/data-suit-group="0"/);assert(!compact.includes('data-card='));
 vm.runInContext('openBatakSuit(0)',ctx);assert.match(html,/batak-fan-cards/);
 assert.match(html,/data-card="11"/);assert.match(html,/data-card="5" disabled/);assert(!html.includes('>16<'));
 g.trickRevealUntil=Date.now()+2000;vm.runInContext('openBatakSuit(0)',ctx);assert(!html.includes('data-card='));
 const css=readFileSync('worker/styles.css','utf8');assert.match(css,/\.batak-fan-cards \.playing-card\{width:clamp\(92px,20vw,138px\)/);
});
test('Batak completed hand immediately clears center and adds four cards per win at the correct seat',()=>{
 const source=src.slice(src.indexOf('function compactSeatMarkup'),src.indexOf('function tableView'));
 const g={type:'batak',phase:'play',trump:2,trick:[],lastTrick:[{seat:0,card:12},{seat:1,card:51},{seat:2,card:26},{seat:3,card:11}],won:[2,3,1,0],bidder:0,bid:5};
 const seats=[{name:'Oyuncu'},{name:'R1'},{name:'R2'},{name:'R3'}],r={seat:0,seats,rules:{}};
 const ctx=vm.createContext({r,g,seats,esc:String,avatarMarkup:()=>'',card:c=>'<i>'+c+'</i>'});vm.runInContext(source,ctx);
 let markup=vm.runInContext('batakTrickMarkup(g,seats)',ctx);
 assert.equal((markup.match(/data-trick-seat=/g)||[]).length,0);
 assert.match(markup,/R2 eli aldı/);
 const pile=vm.runInContext('batakWonPile(g,2)',ctx);
 assert.match(pile,/data-batak-pile-seat="2"/);
 assert.equal((pile.match(/class="batak-pile-card"/g)||[]).length,4);
 assert.doesNotMatch(pile,/batak-pile-count|4 kâğıt/);
 assert.equal((vm.runInContext('batakWonPile(g,1)',ctx).match(/class="batak-pile-card"/g)||[]).length,12);
 assert.equal(vm.runInContext('batakWonPile(g,3)',ctx),'');
 g.trick=[{seat:2,card:27}];
 assert.match(vm.runInContext('batakTrickMarkup(g,seats)',ctx),/data-trick-seat="2"/);
 g.trick=[];
 assert.match(vm.runInContext('compactSeatMarkup(r,g,2)',ctx),/trick-winner/);
 assert.match(vm.runInContext('batakSeatBadge(r,g,0)',ctx),/2 el/);assert.match(vm.runInContext('batakSeatBadge(r,g,1)',ctx),/3 el/);
 g.phase='done';assert.match(vm.runInContext('batakSeatBadge(r,g,0)',ctx),/BATTI/);assert.match(vm.runInContext('batakSeatBadge(r,g,1)',ctx),/3 el/);
 r.rules.teams=true;assert.match(vm.runInContext('batakSeatBadge(r,g,2)',ctx),/BATTI/);
});

test('Batak fan single tap selects; double tap plays one legal card, wrong or unavailable card never plays',()=>{
 const g={type:'batak',round:1,actions:5,hand:[1,5,11,16],turn:0,phase:'play',legal:[1,11],trump:0};
 let now=1000,actions=[],closed=0;
 const ctx=vm.createContext({room:{id:'table',seat:0,game:g},g,Date:{now:()=>now},busy:false,dc:{querySelectorAll:()=>[]},play:a=>actions.push(a),closeDialog:()=>closed++});
 vm.runInContext(code,ctx);
 const tap=c=>vm.runInContext('handleBatakFanTap('+c+')',ctx);
 tap(5);tap(5);assert.equal(actions.length,0);
 tap(11);assert.equal(actions.length,0);now+=200;tap(11);
 assert.equal(actions.length,1);assert.equal(actions[0].card,11);assert.equal(closed,1);
 tap(11);assert.equal(actions.length,1);
 g.turn=1;now+=200;tap(11);assert.equal(actions.length,1);
 g.turn=0;g.actions++;g.trickRevealUntil=now+2000;tap(1);tap(1);assert.equal(actions.length,1);
});

test('Batak trump is displayed in full Turkish with a symbol, including the unchosen state',()=>{
 const source=src.slice(src.indexOf('function batakTrumpMarkup'),src.indexOf('function tableView'));
 const ctx=vm.createContext({g:{round:1,bid:5,trump:null}});vm.runInContext(source,ctx);
 assert.match(vm.runInContext('batakTrumpMarkup(g)',ctx),/KOZ SEÇİLMEDİ/);
 for(const [i,expected] of ['♠ KOZ: MAÇA','♥ KOZ: KUPA','♦ KOZ: KARO','♣ KOZ: SİNEK'].entries()){
  const html=vm.runInContext('g.trump='+i+';batakTrumpMarkup(g)',ctx);
  assert(html.includes(expected),html);
 }
 assert.match(readFileSync('worker/styles.css','utf8'),/\.batak-trump-badge/);
});

test('Batak shows the first played suit, not trump, throughout the trick and its completed reveal',()=>{
 const source=src.slice(src.indexOf('function batakTrumpMarkup'),src.indexOf('function tableView'));
 const g={round:1,bid:5,trump:2,trick:[],lastTrick:[]},ctx=vm.createContext({g});
 vm.runInContext(source,ctx);
 assert.match(vm.runInContext('batakLeadMarkup(g)',ctx),/İlk kâğıt bekleniyor/);
 for(const [i,name] of ['MAÇA','KUPA','KARO','SİNEK'].entries()){
  g.trick=[{seat:1,card:i*13},{seat:2,card:26}];
  assert.match(vm.runInContext('batakLeadMarkup(g)',ctx),new RegExp('Oynanan renk: '+name));
  g.lastTrick=g.trick;g.trick=[];
  assert.match(vm.runInContext('batakLeadMarkup(g)',ctx),new RegExp('Oynanan renk: '+name));
 }
 assert.match(vm.runInContext('batakTrumpMarkup(g)',ctx),/KOZ: KARO/);
 const table=src.slice(src.indexOf('function tableView'),src.indexOf('function sortedCardGroups'));
 assert(!table.includes('batakTrumpMarkup(g)'));assert(table.includes('batakLeadMarkup(g)'));
});

test('Every court card has the correct suit printed in both portrait corners; Hoskin display ranks A 10 K Q J without changing its rules',()=>{
 const ctx=vm.createContext({g:{type:'hoskin',hand:[0,1,2,3,4,20,21,22,23,24]},room:{seat:0}});
 vm.runInContext(src.slice(src.indexOf('function faceMarkup'),src.indexOf('const isOkeyGame'))+code,ctx);
 for(let i=0;i<4;i++)for(const r of [9,10,11]){
  const c=13*i+r,suit=['♠','♥','♦','♣'][i];
  const markup=vm.runInContext('card('+c+')',ctx);
  assert(markup.includes('court-suit-top" aria-hidden="true">'+suit));
  assert(markup.includes('court-suit-bottom" aria-hidden="true">'+suit));
  for(const other of ['♠','♥','♦','♣'].filter(x=>x!==suit))assert(!markup.includes(other));
 }
 const cards=JSON.parse(vm.runInContext('JSON.stringify(sortedCardGroups(g)[0].cards)',ctx));
 assert.deepEqual(cards,[4,24,3,23,2,22,1,21,0,20]);
});

test('Only the highest accepted bidder has the moving golden numeral; the marker transfers and stops after trump',()=>{
 const g={type:'batak',phase:'bid',turn:1,bid:6,bidder:0,won:[0,0,0,0],trick:[],lastTrick:[],hand:[1,2],passed:[false,false,false,false]};
 const r={seat:0,game:g,seats:[{name:'Oyuncu'},{name:'R1'},{name:'R2'},{name:'R3'}]};
 const ctx=vm.createContext({room:r,g,esc:String,card:String,hoCard:String});
 vm.runInContext(src.slice(src.indexOf('function compactSeatMarkup'),src.indexOf('function tableView'))+code,ctx);
 const seat=i=>vm.runInContext('compactSeatMarkup(room,g,'+i+')',ctx);
 assert.match(seat(0),/En yüksek teklif: 6/);assert.match(seat(0),/bid-led-outline[^>]*>6<\/text>/);
 for(let i=1;i<4;i++)assert(!seat(i).includes('batak-bid-leader'));
 g.bid=7;g.bidder=1;g.turn=2;g.bids=[6,7,null,null];g.bidStatus=['pass','raise',null,'done'];g.passed[3]=true;
 assert(!seat(0).includes('batak-bid-leader'));assert.match(seat(1),/En yüksek teklif: 7/);assert.match(seat(0),/Son teklif: 6/);assert.match(seat(0),/>PAS</);assert.match(seat(3),/>TAMAM</);
 g.phase='trump';g.turn=1;assert.match(seat(1),/İhaleyi aldı: 7/);
 assert(!vm.runInContext('batakControls(g)',ctx).includes('gold-trump-prompt'));
 r.seat=1;assert.match(vm.runInContext('batakControls(g)',ctx),/gold-trump-prompt">Kozunu seç/);
 g.phase='play';assert(!seat(1).includes('batak-bid-leader'));assert.match(seat(1),/0 el/);
 const css=readFileSync('worker/styles.css','utf8');assert.match(css,/animation:bid-gold-trace 1.05s linear infinite/);assert.match(css,/stroke-dashoffset:-34/);assert.match(css,/animation:trump-gold-shine/);
});

test('Hoşkin double-tap expands the group, single-tap plays individual physical cards',()=>{
 const g={type:'hoskin',round:1,actions:10,hand:[4,24,44,64,0,5,25,15,55],turn:0,phase:'play',legal:[4,24,44,64],trump:1};
 let html='',now=1000,actions=[],closed=0;
 const room={id:'hoskin-room',seat:0,game:g};
 const renderer=(c,click,disabled)=>'<button type="button" '+(click?'data-card="'+c+'"':'')+(disabled?' disabled':'')+'>'+c+'</button>';
 const ctx=vm.createContext({room,g,esc:String,card:()=>{throw Error('Use Hoşkin card renderer')},hoCard:renderer,dialog:s=>html=s,closeDialog:()=>closed++,$:()=>({}),dc:{querySelectorAll:()=>[]},busy:false,Date:{now:()=>now},play:a=>actions.push(a)});
 vm.runInContext(code,ctx);
 const hand=vm.runInContext('cardHand(g)',ctx);
 assert.match(hand,/hoskin-suit-group/);assert.match(hand,/data-suit-group="0"/);assert.match(hand,/data-ho-play="4"/);assert(!hand.includes('data-card='));
 vm.runInContext('hoHandleGroupTap(0)',ctx);assert.equal(html,'');now+=200;vm.runInContext('hoHandleGroupTap(0)',ctx);
 assert.match(html,/hoskin-fan/);assert.match(html,/data-ready="true"/);
 for(const id of [4,24,44,64])assert.match(html,new RegExp('data-card="'+id+'"'));
 assert.match(html,/data-card="0" disabled/);assert(!html.includes('>25<'));
 const tap=c=>vm.runInContext('handleBatakFanTap('+c+')',ctx);
 tap(0);tap(0);assert.equal(actions.length,0);
 tap(24);assert.equal(actions.length,1);assert.equal(actions[0].card,24);assert.equal(closed,1);
 g.hand=g.hand.filter(c=>c!==24);g.actions++;g.turn=1;tap(44);assert.equal(actions.length,1);
 vm.runInContext('openBatakSuit(0)',ctx);assert.match(html,/data-ready="false"/);assert(!html.includes('data-card='));
 g.turn=0;g.phase='bid';tap(64);assert.equal(actions.length,1);
 g.phase='play';g.actions++;g.trickRevealUntil=now+1000;tap(64);assert.equal(actions.length,1);
 now+=1001;tap(64);assert.equal(actions.length,2);assert.equal(actions[1].card,64);
});

test('Classic game is labelled OKEY on the salon and in the table title, distinct from 101 Okey',()=>{
 const line=src.slice(src.indexOf('const gameTitle='),src.indexOf('const gameTitle=')+240);
 assert.match(line,/t==='classic'\?'OKEY':'101 Okey'/);
 assert.match(src,/data-create="classic"[^]*?<strong>OKEY<\/strong>/);
 assert(!src.includes('Normal Okey'));
});

test('Every numeric Batak card and Hoşkin ten has exactly one centered symbol, while aces and court cards remain distinct',()=>{
 const cardSource=src.slice(src.indexOf('function faceMarkup'),src.indexOf('const isOkeyGame'));
 const hoSource=src.slice(src.indexOf('function hoText'),src.indexOf('// After taking the burial'));
 const ctx=vm.createContext({});vm.runInContext(cardSource+hoSource,ctx);
 for(let suit=0;suit<4;suit++){
  for(let copy=0;copy<4;copy++){
   const html=vm.runInContext('hoCard('+ (suit*5+3+20*copy) +')',ctx);assert.equal((html.match(/<i class="pip-/g)||[]).length,1);assert.match(html,/aria-label="10 /);
  }
  for(let rank=2;rank<=10;rank++){
   const html=vm.runInContext('card('+(suit*13+rank-2)+')',ctx);assert.equal((html.match(/<i class="pip-/g)||[]).length,1);
   assert.match(html,/single-pip-card/);assert.match(html,/pip-x50 pip-y50/);assert.doesNotMatch(html,/pip-x22|pip-x78/);
   assert.match(html,new RegExp('class="card-index number-index">'+rank+'</span>'));
   assert.match(html,new RegExp('class="card-index reverse number-index">'+rank+'</span>'));
   assert(!html.includes('<small>'));
  }
  assert.equal((vm.runInContext('card('+(suit*13+12)+')',ctx).match(/<i class="pip-/g)||[]).length,1);
  for(let rank=9;rank<=11;rank++)assert.match(vm.runInContext('card('+(suit*13+rank)+')',ctx),/court-figure/);
 }
});
test('HOŞKİN displays only a live score on the won pile and upcoming turn and collect outlines',()=>{
 const source=src.slice(src.indexOf('function compactSeatMarkup'),src.indexOf('function tableView'));
 const g={type:'hoskin',phase:'play',rules:{noTrick:true},turn:1,bid:350,bidder:1,won:[0,2,1],cardPoints:[0,37,12],meldPoints:[80,300,60],trick:[],lastTrick:[{seat:0,card:4},{seat:1,card:3},{seat:2,card:1}],lastTrickWinner:1,lastTrickPoints:24,trickRevealUntil:3400,lastActionAt:1000,soundEvents:[{kind:'play',seat:2}]};
 const room={id:'test',type:'hoskin',seat:0,seats:[{name:'Konuk Kişisi'},{name:'Robot 1'},{name:'Robot 2'}],scores:[0,0,0]};
 let now=1000;const ctx=vm.createContext({g,room,esc:String,Date:{now:()=>now},hoCard:c=>'<button class="playing-card">'+c+'</button>'});vm.runInContext(source,ctx);
 const run=expr=>vm.runInContext(expr,ctx);
 const panel=run('hoSeatPanel(room,g,1)');assert.match(panel,/data-ho-pile-seat="1"/);assert.match(panel,/ho-pile-points">337/);assert.doesNotMatch(panel,/6 kâğıt|Beyan|kaldı|seat-times|compact-count/);assert.equal((panel.match(/class="ho-pile-card"/g)||[]).length,6);
 assert.match(run('hoSeatPanel(room,g,0,true)'),/K.K./);assert.doesNotMatch(run('hoSeatPanel(room,g,2)'),/ho-flash-turn/);
 let html=run('hoTrickMarkup(g,room.seats)');assert.match(html,/ho-revealing/);assert.equal((html.match(/data-trick-seat=/g)||[]).length,3);
 now=2300;assert.equal(run('hoFlashState(g,2)'),'');assert.equal(run('hoFlashState(g,1)'),'');
 now=3401;html=run('hoTrickMarkup(g,room.seats)');assert.doesNotMatch(html,/data-trick-seat=/);assert.match(run('hoSeatPanel(room,g,1)'),/ho-flash-collect/);
 now=4401;assert.equal(run('hoFlashState(g,1)'),'ho-flash-turn');g.turn=2;assert.equal(run('hoFlashState(g,1)'),'');assert.equal(run('hoFlashState(g,2)'),'ho-flash-turn');assert.equal(run('hoLeadText(g)'),'RENK BEKLENİYOR');g.trick=[{seat:2,card:7},{seat:0,card:19}];assert.equal(run('hoLeadText(g)'),'♥ KUPA');
 g.cardPoints[1]+=13;assert.match(run('hoSeatPanel(room,g,1)'),/ho-pile-points">350/);
 g.phase='done';g.delta=[80,-350,72];assert.match(run('hoSeatPanel(room,g,1)'),/ho-pile-points">-350/);
 assert.match(run('landscapeSeats(room,g).top'),/ho-edge-left/);assert.match(run('landscapeSeats(room,g).top'),/ho-edge-right/);assert.doesNotMatch(run('landscapeSeats(room,g).top'),/ho-edge-top/);
 room.seats.push({name:'Robot 3'});assert.match(run('landscapeSeats(room,g).top'),/ho-edge-top/);
});

test('Batak swipe only plays toward the felt, while obeying the current legal hand and turn',()=>{
 const g={type:'batak',phase:'play',turn:0,hand:[1,2],legal:[1],round:1,actions:2};
 const ctx=vm.createContext({room:{id:'test',seat:0,game:g},busy:false,g});
 vm.runInContext(code,ctx);
 const check=(expr)=>vm.runInContext(expr,ctx);
 assert.equal(check('batakCanSwipe(g,1)'),true);
 assert.equal(check('batakCanSwipe(g,2)'),false);
 assert.equal(check('batakTowardTable(200,600,200,540,{left:50,right:350,top:100,bottom:320})'),true);
 assert.equal(check('batakTowardTable(600,200,540,200,{left:50,right:350,top:100,bottom:320})'),true);
 assert.equal(check('batakTowardTable(200,600,200,680,{left:50,right:350,top:100,bottom:320})'),false);
 assert.equal(check('batakTowardTable(200,600,200,592,{left:50,right:350,top:100,bottom:320})'),false);
 g.turn=1;assert.equal(check('batakCanSwipe(g,1)'),false);
});

test('Compact Batak suit cards receive pointer events and directly throw the selected legal card without opening a fan',()=>{
 const g={type:'batak',phase:'play',turn:0,hand:[1,2,3],legal:[1,2],round:1,actions:2};
 const actions=[];let opened=0;
 const rect={left:30,right:370,top:100,bottom:300};
 const ctx=vm.createContext({room:{id:'test',seat:0,game:g},g,busy:false,document:{querySelector:()=>({getBoundingClientRect:()=>rect})},play:x=>actions.push(x),closeDialog:()=>opened++,card:c=>'<button type="button" class="playing-card">'+c+'</button>'});
 vm.runInContext(code,ctx);
 const html=vm.runInContext('cardHand(g)',ctx);
 assert.match(html,/data-batak-card="2"/);
 const css=readFileSync('worker/styles.css','utf8');
 assert.doesNotMatch(css,/\.batak-suit-group \.playing-card\{pointer-events:none/);
 assert.match(css,/\.batak-suit-group \.playing-card\[data-batak-card\]\{pointer-events:auto;touch-action:none/);
 const b={setPointerCapture(){}};
 ctx.b=b;vm.runInContext('bindBatakSwipe(b,2)',ctx);
 const event=(x,y,timeStamp=0)=>({button:0,pointerId:5,isPrimary:true,pointerType:'touch',clientX:x,clientY:y,timeStamp});
 b.onpointerdown(event(150,550,0));b.onpointerup(event(150,480,65));
 assert.equal(actions.length,1);assert.equal(actions[0].card,2);assert.equal(opened,0);
 ctx.b=b;vm.runInContext('bindBatakSwipe(b,3)',ctx);
 b.onpointerdown(event(150,550,0));b.onpointerup(event(150,480,65));
 assert.equal(actions.length,1);
});

test('Slow drag follows touch without playing until released on felt; quick directional flick works in Batak and Hoşkin',()=>{
 for(const type of ['batak','hoskin']){
  const g={type,phase:'play',turn:0,hand:[1,2],legal:[1],round:1,actions:2};
  let actions=[],ghost;
  const rect={left:50,right:350,top:100,bottom:320};
  const ctx=vm.createContext({room:{id:type,seat:0,game:g},g,busy:false,play:a=>actions.push(a),document:{querySelector:()=>({getBoundingClientRect:()=>rect}),body:{append(n){ghost=n}}}});
  vm.runInContext(code,ctx);
  const b={setPointerCapture(){},getBoundingClientRect:()=>({width:60,height:90}),cloneNode:()=>({style:{},classList:{add(){}},removeAttribute(){},setAttribute(){},remove(){}})};
  ctx.b=b;vm.runInContext('bindBatakSwipe(b,1)',ctx);
  const e=(x,y,t)=>({button:0,pointerId:5,isPrimary:true,clientX:x,clientY:y,timeStamp:t});
  b.onpointerdown(e(200,600,0));assert.equal(ghost.style.width,'87px');
  b.onpointermove(e(200,400,300));assert.equal(ghost.style.top,'400px');assert.equal(actions.length,0);
  b.onpointerup(e(200,400,500));assert.equal(actions.length,0);
  b.onpointerdown(e(200,600,600));b.onpointermove(e(200,250,1000));assert.equal(actions.length,0);
  assert.equal(ghost.style.top,'250px');b.onpointerup(e(200,250,1200));assert.equal(actions.length,1);
  b.onpointerdown(e(200,600,1500));b.onpointermove(e(200,560,1540));assert.equal(actions.length,1);
  b.onpointerup(e(200,520,1570));assert.equal(actions.length,2);
  b.onpointerdown(e(200,600,2000));b.onpointermove(e(200,650,2040));b.onpointerup(e(200,680,2070));assert.equal(actions.length,2);
  b.onpointerdown(e(200,600,2500));b.onpointermove(e(200,530,2540));b.onpointerup(e(200,530,2800));assert.equal(actions.length,2);
  b.onpointerdown(e(200,600,3000));b.onpointermove(e(200,200,3350));b.onpointercancel(e(200,200,3400));assert.equal(actions.length,2);
 }
});

test('Batak expands the forced suit on the table, switches to trump when void, and marks only legal cards',()=>{
 const g={type:'batak',phase:'play',turn:1,hand:[0,5,13,26,39],trump:2,trick:[{seat:3,card:10}],legal:[]};
 const ctx=vm.createContext({g,room:{seat:0},card:c=>'<button type="button" class="playing-card">'+c+'</button>'});
 vm.runInContext(code,ctx);
 const check=()=>vm.runInContext('batakFocusSuit(g)',ctx);
 const hand=()=>vm.runInContext('cardHand(g)',ctx);
 assert.equal(check(),0);assert.match(hand(),/batak-focus-suit[^>]*data-suit-group="0"/);
 assert.match(hand(),/batak-has-focus/);
 g.turn=0;g.legal=[5];assert.equal(check(),0);
 assert.match(hand(),/data-batak-card="5" data-batak-legal="true"/);
 assert.match(hand(),/data-batak-card="0" data-batak-legal="false"/);
 g.hand=[13,26,39];g.legal=[26];assert.equal(check(),2);assert.match(hand(),/batak-focus-suit[^>]*data-suit-group="2"/);
 g.hand=[13,39];g.legal=[13,39];assert.equal(check(),null);assert.doesNotMatch(hand(),/batak-has-focus/);
 g.trick=[];assert.equal(check(),null);
 const css=readFileSync('worker/styles.css','utf8');assert.match(css,/grid-column:1\/-1;grid-row:1;outline:2px solid #ffe080/);
});

test('Hoşkin horizontal browsing scrolls cards without playing, vertical drag still plays',()=>{
 const g={type:'hoskin',phase:'play',turn:0,hand:[1,2],legal:[1],round:1,actions:2};let actions=[];
 const area={scrollLeft:10},rect={left:50,right:350,top:100,bottom:320};
 const ctx=vm.createContext({room:{id:'test',seat:0,game:g},g,busy:false,play:a=>actions.push(a),document:{querySelector:()=>({getBoundingClientRect:()=>rect}),body:{append(){}}}});
 vm.runInContext(code,ctx);
 const b={closest:()=>area,setPointerCapture(){},getBoundingClientRect:()=>({width:60,height:90}),cloneNode:()=>({style:{},classList:{add(){}},removeAttribute(){},setAttribute(){},remove(){}})};
 ctx.b=b;vm.runInContext('bindBatakSwipe(b,1)',ctx);
 const e=(x,y,t)=>({button:0,pointerId:5,isPrimary:true,clientX:x,clientY:y,timeStamp:t});
 b.onpointerdown(e(500,200,0));b.onpointermove(e(400,204,50));b.onpointerup(e(270,204,100));assert.equal(area.scrollLeft,110);assert.equal(actions.length,0);
 b.onpointerdown(e(200,600,200));b.onpointermove(e(202,450,300));b.onpointerup(e(202,250,500));assert.equal(actions.length,1);
});

test('Batak visual order is A 10 K Q J followed by remaining ranks, independent of trick power',()=>{
 const g={type:'batak',hand:[0,7,8,9,10,11,12,4]};
 const ctx=vm.createContext({g});vm.runInContext(code,ctx);
 assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(sortedCardGroups(g)[0].cards)',ctx)),[12,8,11,10,9,7,4,0]);
});

test('all Hoşkin modes prepare the led suit before turn, and keep only legal cards playable',()=>{
 for(const mode of ['solo','teams','three']){
  const g={type:'hoskin',rules:{mode,follow:'raise'},phase:'play',turn:2,hand:[4,8,9,23,41,52],trump:2,trick:[{seat:1,card:6}],legal:[]};
  const ctx=vm.createContext({g,room:{seat:0},hoCard:(c,click,disabled)=>'<button data-card="'+c+'"'+(disabled?' disabled':'')+'>'+c+'</button>'});
  vm.runInContext(code,ctx);
  const html=()=>vm.runInContext('cardHand(g)',ctx),focus=()=>vm.runInContext('hoFocusSuit(g)',ctx);
  assert.equal(focus(),1);
  assert.match(html(),/ho-focus-suit" data-suit-group="1"/);
  assert.match(html(),/OYNANACAK KÂĞITLAR · ♥ KUPA/);
  assert.match(html(),/data-ho-play="8" disabled/);
  g.turn=0;g.legal=[8,9];assert.match(html(),/data-ho-legal="true" data-ho-play="8">/);
  assert.match(html(),/data-ho-legal="false" data-ho-play="4" disabled/);
  g.hand=[4,23,52];g.legal=[52];assert.equal(focus(),2);assert.match(html(),/ho-focus-suit" data-suit-group="2"/);
  g.hand=[4,23,56];g.legal=[4,23,56];assert.equal(focus(),'free');
  assert.match(html(),/ho-focus-suit" data-suit-group="free"/);
  assert.equal((html().match(/data-ho-play=/g)||[]).length,3);
  g.trick=[];assert.doesNotMatch(html(),/ho-has-focus/);
  g.phase='prebid';g.trick=[{seat:1,card:6}];assert.doesNotMatch(html(),/ho-has-focus/);
 }
});
