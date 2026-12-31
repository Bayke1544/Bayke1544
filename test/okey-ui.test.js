import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as sorts from '../worker/okey-sort.js';
import * as rules from '../worker/okey-rules.js';
import {newGame,publicGame} from '../worker/game.js';
const source=readFileSync('worker/client.js','utf8');
const controls=source.slice(source.indexOf('const isOkeyGame='),source.indexOf('function tableView()'))+source.slice(source.indexOf('function openingChoice(g,mode)'),source.indexOf('function voicePanel()'));
function harness(type='okey'){
 const game=publicGame(newGame(type),0),room={id:'test',seat:0,game};
 let time=1000,actions=[];
 const ctx=vm.createContext({...sorts,...rules,room,selected:[],groups:[],busy:false,clubTitle:'Kahve Zamanı',localStorage:{getItem:()=>null,setItem:()=>{}},esc:x=>String(x),render:()=>{},toast:()=>{},playEffect:async()=>{},play:x=>actions.push(x),performance:{now:()=>time},Map,Set});
 vm.runInContext(controls,ctx);
 return {ctx,game,actions,tick:n=>{time+=n},run:code=>vm.runInContext(code,ctx)};
}
test('rack displays logo, all tiles and two sorting actions; pile renders four discard stations and stock',()=>{
 const h=harness();let markup=h.run('okeyControls(room.game)');
 assert(markup.includes('rack-emblem'));assert(markup.includes('/icon-192.png'));assert(markup.includes('Seri diz'));assert(markup.includes('Çift diz'));assert(!markup.includes('Denge diz'));assert(!markup.includes('Renge diz'));
 assert.equal((markup.match(/data-select=/g)||[]).length,22);
 const piles=h.run('okeyPiles(room.game,0)');assert(piles.includes('Ortadan çek'));assert(piles.includes('Soldan al'));assert(piles.includes('Taş at'));assert(piles.includes('Gösterge'));
 const c=harness('classic');const classic=c.run('okeyControls(room.game)');assert.equal((classic.match(/data-select=/g)||[]).length,15);assert(!classic.includes('Denge diz'));assert(classic.includes('Çift diz'));
});
test('mobile double-tap sends exactly one valid action, single tap only selects',()=>{
 const h=harness(),id=h.game.hand[0];
 h.run('handleTileTap('+id+')');assert.equal(h.actions.length,0);h.tick(200);h.run('handleTileTap('+id+')');assert.equal(h.actions.length,1);assert.equal(h.actions[0].kind,'discard');assert.equal(h.actions[0].card,id);
 h.game.actions++;h.game.turn=1;h.tick(500);h.run('handleTileTap('+id+')');h.tick(100);h.run('handleTileTap('+id+')');assert.equal(h.actions.length,1);
 h.game.turn=0;h.game.step='draw';h.game.actions++;h.tick(500);h.run("handlePileTap('stock')");h.tick(150);h.run("handlePileTap('stock')");assert.equal(h.actions[1].kind,'draw');assert.equal(h.actions[1].source,'stock');
 h.game.discard[3]=[1];h.game.actions++;h.tick(500);h.run("handlePileTap('left')");h.tick(150);h.run("handlePileTap('left')");assert.equal(h.actions[2].source,'discard');
 h.game.step='discard';h.game.fromDiscard=true;h.game.takenTile=id;h.game.actions++;h.tick(500);h.run('handleTileTap('+id+')');h.tick(150);h.run('handleTileTap('+id+')');assert.equal(h.actions[3].kind,'return');
});
test('expanded racks have four additional positions and manual movement keeps exact tile IDs',()=>{
 const h=harness();
 const markup=h.run('okeyRack(room.game)');
 assert.equal((markup.match(/data-rack-slot=/g)||[]).length,26);
 assert.equal((markup.match(/class="rack-slot"/g)||[]).length,4);
 const slots=Array.from(markup.matchAll(/data-rack-slot="(\d+)"(?: data-select="(\d+)")?/g),m=>m[2]===undefined?null:Number(m[2]));
 const from=slots.findIndex(c=>c!==null),to=slots.indexOf(null),id=slots[from];[slots[from],slots[to]]=[slots[to],slots[from]];
 h.run('manualRack='+JSON.stringify(slots)+';manualRackKey=room.id+":"+room.game.round+":"+room.game.type');
 const updated=h.run('okeyRack(room.game)');
 assert(updated.includes('data-rack-slot="'+to+'" data-select="'+id+'"'));
 const c=harness('classic');assert.equal((c.run('okeyRack(room.game)').match(/data-rack-slot=/g)||[]).length,20);
});
test('red, blue, black and gold tiles use the requested matching colored hearts, with joker marks and accessible colors',()=>{
 const h=harness();
 const samples=h.run('[0,13,26,39].map(c=>tile(c,{indicatorColor:3,indicatorRank:12},false))');
 assert(samples[0].includes('red'));assert(samples[0].includes('♥'));
 assert(samples[1].includes('blue'));assert(samples[1].includes('♥'));
 assert(samples[2].includes('black'));assert(samples[2].includes('♥'));
 assert(samples[3].includes('yellow'));assert(samples[3].includes('♥'));
 assert(samples[3].includes('Altın sarısı'));
 const css=readFileSync('worker/styles.css','utf8');
 assert(css.includes('#ef1024'));assert(css.includes('#f8c400'));
 const pile=h.run('pileFace(39,{indicatorColor:3,indicatorRank:12})');
 assert(pile.includes('Altın sarısı'));assert(pile.includes('♥'));
});
test('left discard double tap accepts slower mobile fingers without issuing duplicate actions',()=>{
 const h=harness();h.game.step='draw';h.game.discard[3]=[77];h.game.discard[1]=[9];
 h.run("handlePileTap('left')");h.tick(600);h.run("handlePileTap('left')");
 assert.equal(h.actions.length,1);assert.equal(h.actions[0].source,'discard');
 h.run("handlePileTap('left')");assert.equal(h.actions.length,1);
});

test('all four Okey discard slots are visible from each viewpoint, with taken tiles removed',()=>{
 const h=harness();
 h.game.discard=[[1],[14],[27],[40]];h.game.lastDiscard=[1,14,27,40];h.game.step='draw';
 h.game.discard[1]=[];h.game.discard[2]=[];
 for(let me=0;me<4;me++){
  const html=h.run('okeyPiles(room.game,'+me+')');
  assert.equal((html.match(/data-discard-seat=/g)||[]).length,4);
  for(let i=0;i<4;i++)assert(html.includes('data-discard-seat="'+i+'"'));
  assert.match(html,new RegExp('class="pile-control public-pile next-pile" data-discard-seat="'+((me+1)%4)+'"'));
  assert.match(html,new RegExp('class="pile-control public-pile across-pile" data-discard-seat="'+((me+2)%4)+'"'));
  assert(!html.includes('Alındı'));assert.equal((html.match(/data-pile-depth="0"/g)||[]).length,2);
 }
 const html=h.run('okeyPiles(room.game,0)');
 assert.match(html,/data-discard-seat="3" data-pile="left"/);
 assert.match(html,/data-discard-seat="0" data-pile="discard"/);
});

test('101 and normal Okey place nameplates with each corresponding discard in a four-edge cross',()=>{
 for(const type of ['okey','classic']){
  const h=harness(type);
  h.run("room.seats=[{name:'Oyuncu'},{name:'Sağ oyuncu'},{name:'Karşı oyuncu'},{name:'Sol oyuncu'}]");
  const html=h.run('okeyPiles(room.game,0)');
  assert.equal((html.match(/class="compact-seat /g)||[]).length,4);
  assert.match(html,/okey-station-across[^]*?Karşı oyuncu[^]*?data-discard-seat="2"/);
  assert.match(html,/okey-station-left[^]*?Sol oyuncu[^]*?data-discard-seat="3"/);
  assert.match(html,/okey-station-next[^]*?Sağ oyuncu[^]*?data-discard-seat="1"/);
  assert.match(html,/okey-station-right[^]*?Oyuncu[^]*?data-discard-seat="0"/);
  assert.match(html,/okey-center-stock[^]*?Ortadan çek[^]*?Gösterge/);
 }
 assert.match(readFileSync('worker/styles.css','utf8'),/grid-template-areas:"\. across \." "left stock next" "\. right \."/);
});

test('Real joker is plain white in both Okey games; fake joker has Gemini and OK only',()=>{
 const h=harness('classic');
 const real=h.run("tile(3,{type:'classic',indicatorColor:0,indicatorRank:3},true)");
 assert.match(real,/okey-face-down/);assert.match(real,/okey-back-face/);assert.match(real,/data-select="3"/);assert(!real.includes('tile-number'));
 const pile=h.run("pileFace(3,{type:'classic',indicatorColor:0,indicatorRank:3})");
 assert.match(pile,/okey-back-face/);assert(!pile.includes('tile-number'));
 for(const type of ['classic','okey']){
  const fake=h.run("tile(104,{type:'"+type+"',indicatorColor:0,indicatorRank:3},true)");
  assert.match(fake,/false-helmet/);assert.match(fake,/SAHTE/);assert.match(fake,/false-okey-mark/);assert.match(fake,/♊/);assert.match(fake,/>OK</);assert(!fake.includes('S.O.'));assert(!fake.includes('tile-number'));assert(!fake.includes('okey-face-down'));
 }
 const open=h.run("tile(3,{type:'okey',indicatorColor:0,indicatorRank:3},true)");
 assert.match(open,/okey-back-face/);assert.match(open,/okey-face-down/);assert(!open.includes('tile-number'));assert(!open.includes('♥★'));
});

test('101 pair sorting actually arranges physical duplicates and reports the pair count; classic also supports pair arrangement',()=>{
 const h=harness();
 h.game.indicatorColor=3;h.game.indicatorRank=12;
 h.game.hand=[0,52,13,65,26,78,1,53,14,66,2,3,4,5,6,7,8,9,10,11,12,20];
 h.run("changeRackMode('pairs')");
 assert.equal(h.run('activeRackMode(room.game)'),'pairs');
 const plan=JSON.parse(h.run('JSON.stringify(rackPlan(room.game))'));
 assert.equal(plan.groups.length,5);
 assert(plan.groups.every(g=>g.length===2&&g[1]-g[0]===52));
 const html=h.run('rackSortBar(room.game)');assert.match(html,/data-rack-mode="pairs" aria-pressed="true"/);assert.match(html,/5 çift/);
 h.run("changeRackMode('balance')");assert.equal(h.run('activeRackMode(room.game)'),'pairs');
 const c=harness('classic');c.run("rackMode='pairs'");assert.equal(c.run('activeRackMode(room.game)'),'pairs');
});

test('101 displays four named grid zones, all open groups, dynamic extension target and 101 penalty',()=>{
 const h=harness();h.ctx.room.seats=[{name:'Oyuncu'},{name:'Bir'},{name:'İki'},{name:'Üç'}];h.game.indicatorColor=3;h.game.indicatorRank=1;h.game.opened=['sets','sets',null,null];
 h.game.openingValues=[120,130,null,null];h.game.rules.escalating=true;h.game.discardPenalties=[101,0,0,0];
 h.game.melds=Array.from({length:8},(_,i)=>({seat:i%4,cards:[3,4,5],pair:false}));h.ctx.selected=[6];
 let html=h.run('okeyMeldBoard(room.game,0)');assert.equal((html.match(/data-open-seat=/g)||[]).length,4);assert.equal((html.match(/class="okey-table-group/g)||[]).length,8);assert.match(html,/Oyuncu/);assert.match(html,/130 açtı/);assert.match(html,/En yüksek açılış: 130/);assert.match(html,/data-extend=/);assert.match(html,/\+101 ceza/);
 h.game.melds=h.game.melds.map(m=>({...m,cards:[3,4,5,6]}));html=h.run('okeyMeldBoard(room.game,0)');assert.doesNotMatch(html,/data-extend=/);
});

test('Independent SERİ AÇ and ÇİFT AÇ buttons use the whole hand, not active sorting',()=>{
 const h=harness();Object.assign(h.game,{indicatorColor:3,indicatorRank:12,hand:[0,52,13,65,26,78,1,53,14,66,2,3,4,5,6,7,8,9,10,11,12,20]});
 let html=h.run('okeyControls(room.game)');
 assert.match(html,/id="openPairs" ><strong>ÇİFT AÇ<\/strong><small>5 \/ 5 çift/);
 assert.match(html,/id="openSets" [^>]*><strong>SERİ AÇ/);
 h.run("submitOkeyOpening('pairs')");assert.equal(h.actions.length,1);assert.equal(h.actions[0].mode,'pairs');assert.equal(h.actions[0].groups.length,5);
 h.game.hand=h.game.hand.filter(c=>c!==66);html=h.run('okeyControls(room.game)');
 assert.match(html,/id="openPairs" disabled><strong>ÇİFT AÇ<\/strong><small>4 \/ 5 çift/);h.run("submitOkeyOpening('pairs')");assert.equal(h.actions.length,1);
 h.game.hand.push(66);h.game.step='draw';assert.match(h.run('okeyControls(room.game)'),/id="openPairs" disabled/);
 h.game.step='discard';h.game.turn=1;assert.match(h.run('okeyControls(room.game)'),/id="openPairs" disabled/);
 h.game.turn=0;h.run("changeRackMode('pairs')");h.game.rules.escalating=true;h.game.openingValues=[null,300,null,null];
 const html2=h.run('okeyControls(room.game)');assert.match(html2,/301 puan/);assert.match(html2,/id="openPairs" >/);
 const c=harness('classic');assert.doesNotMatch(c.run('okeyControls(room.game)'),/id="openPairs"/);
});
test('Manual pair group opening requires five distinct pairs and leaves a discard',()=>{
 const h=harness();Object.assign(h.game,{indicatorColor:3,indicatorRank:12,hand:[0,52,13,65,26,78,1,53,14,66,2]});
 h.run("groups=[[0,52],[13,65],[26,78],[1,53]]");assert.match(h.run('okeyControls(room.game)'),/id="openPairs" disabled/);
 h.run("groups.push([14,66])");assert.match(h.run('okeyControls(room.game)'),/id="openPairs" >/);
 h.run("submitOkeyOpening('pairs')");assert.equal(h.actions[0].groups.length,5);
 h.game.hand.pop();assert.match(h.run('okeyControls(room.game)'),/id="openPairs" disabled/);
});

test('classic corner squares are present before the first throw, and every seat retains its own top and depth',()=>{
 const h=harness('classic');h.game.discard=[[],[],[],[]];h.game.lastDiscard=[null,null,null,null];
 for(let me=0;me<4;me++){
  const html=h.run('okeyPiles(room.game,'+me+')');
  assert.equal((html.match(/classic-discard-square/g)||[]).length,4);assert.equal((html.match(/data-pile-depth="0"/g)||[]).length,4);
  assert.match(html,new RegExp('okey-station-right[^]*?data-discard-seat="'+me+'"'));
 }
 h.game.discard=[[1,2,3],[14],[27,28],[40]];h.game.lastDiscard=[3,14,28,40];
 let html=h.run('okeyPiles(room.game,0)');
 assert.match(html,/data-discard-seat="0"[^]*?data-pile-depth="3"[^]*?pile-face/);
 h.game.discard[0].pop();html=h.run('okeyPiles(room.game,0)');
 assert.match(html,/data-discard-seat="0"[^]*?data-pile-depth="2"[^]*?pile-face/);
 const css=readFileSync('worker/styles.css','utf8');
 assert.match(css,/classic-corner-piles[\s\S]*?grid-template-areas:"acrossPile acrossName nextPile" "leftName stock nextName" "leftPile ownName ownPile"/);
});

test('classic profiles show Turkish initials centered on the four edges while fixed square piles remain in the corners',()=>{
 const h=harness('classic');h.run("room.seats=[{name:'Konuk Kişisi'},{name:'İkinci Yarışmacı'},{name:'Robot 3'},{name:'Arka'}]");
 const html=h.run('okeyPiles(room.game,0)');
 assert.match(html,/title="Konuk Kişisi"[^>]*>K\.K\.<\/b>/);
 assert.match(html,/title="İkinci Yarışmacı"[^>]*>İ\.Y\.<\/b>/);
 assert.match(html,/title="Robot 3"[^>]*>R\.3<\/b>/);
 assert.match(html,/title="Arka"[^>]*>A\.<\/b>/);
 assert.equal(h.run("seatInitials('ışıklı örnek')"),'I.Ö.');
 const css=readFileSync('worker/styles.css','utf8');
 assert.match(css,/okey-station-across \.compact-seat\{grid-area:acrossName\}/);
 assert.match(css,/okey-station-right \.compact-seat\{grid-area:ownName\}/);
 assert.match(css,/okey-station-right \.pile-control\{grid-area:ownPile/);
 assert.match(css,/seat-name[^]*?border-radius:50%/);
});

test('Okey draw phase uses SIRA SENDE and rack undo replaces the fake flip button',()=>{
 const h=harness('classic');h.game.step='draw';
 let html=h.run('okeyControls(room.game)');
 assert.match(html,/SIRA SENDE/);assert.doesNotMatch(html,/data-draw="stock"/);
 assert.match(html,/id="undoRack">Geri al/);assert.doesNotMatch(html,/id="flipFake"/);
 assert.match(readFileSync('worker/styles.css','utf8'),/conic-gradient\(#ffdb62 var\(--remaining/);
 h.run("changeRackMode('pairs')");h.run('undoRack()');assert.equal(h.run('activeRackMode(room.game)'),'sets');
});

test('both Okey types expose the next lower tile immediately and leave an empty tile slot when the pile is exhausted',()=>{
 for(const type of ['classic','okey']){
  const h=harness(type);h.game.indicatorColor=3;h.game.indicatorRank=12;
  h.game.discard[3]=[1,2];h.game.lastDiscard=[null,null,null,2];h.game.step='draw';
  const left=()=>h.run('okeyPiles(room.game,0)').split('okey-station-left')[1].split('okey-center-stock')[0];
  assert.match(left(),/Kırmızı 3/);
  h.game.discard[3].pop();h.game.step='discard';h.game.fromDiscard=true;h.game.takenTile=2;
  assert.match(left(),/Kırmızı 2/);assert.doesNotMatch(left(),/Kırmızı 3|Alındı|discard-depth/);
  assert.match(left(),/data-pile="left" disabled/);
  h.game.discard[3].pop();assert.match(left(),/data-pile-depth="0"[^]*?pile-empty/);assert.doesNotMatch(left(),/pile-face|Alındı/);
 }
});
test('table menu has all five games and Okey has a leave action beside the next hand',()=>{
 assert.match(source,/id="tableGamesToggle"/);
 assert.match(source,/\['classic','okey','batak','hoskin','tavla'\]\.map/);
 assert.match(source,/id="okeyLeaveTable">Masadan ayrıl/);
 assert.match(source,/bind\('okeyLeaveTable',\(\)=>returnToSalon\(\)\)/);
});

test('Stock and left discard each support an actual drag draw, with stale/invalid turns rejected',async()=>{
 const src=readFileSync('worker/client.js','utf8'),actions=[];
 const g={type:'classic',phase:'play',step:'draw',turn:0,round:1,actions:4,stockCount:20,discard:[[],[],[],[18]],hand:[1,2]};
 const room={id:'drag',seat:0,game:g};
 const clone={style:{},classList:{add(){}},setAttribute(){},remove(){}};
 const face={cloneNode:()=>clone,getBoundingClientRect:()=>({width:30,height:40})};
 const b={dataset:{pile:'stock'},querySelector:()=>face,classList:{add(){},remove(){}},setPointerCapture(){}};
 const rack={querySelectorAll:()=>[]},dest={closest:sel=>sel==='.rack-frame'?rack:null};
 const ctx=vm.createContext({room,b,busy:false,performance:{now:()=>1000},lastOkeyTap:null,suppressTileClick:0,playEffect:async()=>{},render(){},document:{body:{append(){}},elementFromPoint:()=>dest},play:async a=>{actions.push(a);return true},handlePileTap:()=>{}});
 vm.runInContext(src.slice(src.indexOf('let pileDrag=null'),src.indexOf('function handlePileTap')),ctx);
 const run=x=>vm.runInContext(x,ctx);assert(run("pileDrawKey(room,'left')"));
 run('bindPilePointer(b)');const ev={button:0,pointerId:1,isPrimary:true,clientX:0,clientY:0};
 b.onpointerdown(ev);b.onpointermove({...ev,clientX:30,clientY:30});await b.onpointerup({...ev,clientX:60,clientY:100});
 assert.deepEqual(JSON.parse(JSON.stringify(actions)),[{kind:'draw',source:'stock'}]);
 b.dataset.pile='left';run('bindPilePointer(b)');b.onpointerdown(ev);b.onpointermove({...ev,clientX:30,clientY:30});g.actions++;await b.onpointerup({...ev,clientX:60,clientY:100});assert.equal(actions.length,1);
 assert(run("pileDrawKey(room,'left')"));g.turn=1;assert.equal(run("pileDrawKey(room,'left')"),'');
});
