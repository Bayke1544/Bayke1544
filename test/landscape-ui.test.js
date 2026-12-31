import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const js=readFileSync('worker/client.js','utf8'),css=readFileSync('worker/styles.css','utf8');
const source=js.slice(js.indexOf('function compactSeatMarkup'),js.indexOf('function tableView'));
test('landscape profiles are independent rows: three opponents above felt, local profile below and spectator has no local strip',()=>{
 const r={seat:2,seats:[{name:'Robot 1'},{name:'Robot 2'},{name:'Oyuncu'},{name:'Robot 4'}]},g={phase:'play',turn:2,counts:[14,14,15,14]};
 const ctx=vm.createContext({r,g,esc:String,avatarMarkup:()=>''});
 vm.runInContext(source,ctx);
 const result=vm.runInContext('landscapeSeats(r,g)',ctx);
 assert(!result.top.includes('Oyuncu'));assert.equal((result.top.match(/class="compact-seat /g)||[]).length,3);
 assert(result.bottom.includes('Oyuncu'));assert(result.bottom.includes('SENDE'));
 assert.equal(vm.runInContext('r.seat=null;landscapeSeats(r,g).bottom',ctx),'');
 const table=js.slice(js.indexOf('function tableView'),js.indexOf('function sortedCardGroups'));
 const start=table.indexOf('compact.top'),felt=table.indexOf('<div class="felt">'),bottom=table.indexOf('compact.bottom');
 assert(start<felt&&felt<bottom);
 assert.match(css,/game-landscape \.game-board \.felt \.seat\{display:none!important\}/);
 assert.match(css,/\.landscape-opponents,\.landscape-self\{display:none\}/);
});
test('Samsung-like landscape and portrait dimensions toggle independent layout without touching game state',()=>{
 const viewport={innerWidth:770,innerHeight:264,matchMedia:()=>({matches:true})},classes=new Set();
 const ctx=vm.createContext({window:viewport,document:{body:{classList:{toggle:(k,v)=>v?classes.add(k):classes.delete(k)}}}});
 vm.runInContext(source,ctx);
 for(let i=0;i<100;i++){
  [viewport.innerWidth,viewport.innerHeight]=i%2?[360,770]:[770,264];
  vm.runInContext('syncLandscapeLayout()',ctx);
  assert.equal(classes.has('game-landscape'),i%2===0);
 }
});
test('Okey and Batak opponents are arranged previous player left, next player right',()=>{
 const r={seat:0,type:'okey',seats:[{name:'Self'},{name:'Right robot'},{name:'Across robot'},{name:'Left robot'}]};
 const ctx=vm.createContext({r,esc:String,avatarMarkup:()=>''});vm.runInContext(source,ctx);
 const top=vm.runInContext('landscapeSeats(r,null).top',ctx);
 assert(top.indexOf('Left robot')<top.indexOf('Across robot'));assert(top.indexOf('Across robot')<top.indexOf('Right robot'));
 const batak=vm.runInContext("r.type='batak';landscapeSeats(r,null).top",ctx);assert(batak.indexOf('Left robot')<batak.indexOf('Across robot'));assert(batak.indexOf('Across robot')<batak.indexOf('Right robot'));
});
test('table nameplates omit avatar images, keep the names, turn light, score and nudge; account participant photos remain intact',()=>{
 const r={seat:0,seats:[{id:'a',name:'Oyuncu',avatar:'data:image/jpeg;base64,example'},{id:'b',name:'Rakip',avatar:'data:image/jpeg;base64,example'},{id:'c',name:'Robot 3',bot:true},{id:'d',name:'Konuk'}],reactions:[{target:'b',kind:'nudge'}],rules:{}};
 const g={type:'batak',phase:'play',turn:1,trick:[],lastTrick:[],won:[1,3,0,2],bid:5,bidder:1};
 const ctx=vm.createContext({r,g,esc:String,avatarMarkup:()=>{throw Error('No avatar should be rendered on the table')}});
 vm.runInContext(source,ctx);
 const result=vm.runInContext('landscapeSeats(r,g)',ctx);
 assert.match(result.top,/Rakip/);assert.match(result.bottom,/Oyuncu/);
 assert.match(result.top,/compact-turn/);assert.match(result.top,/3 el/);assert.match(result.top,/nudged-seat/);
 assert(!result.top.includes('player-avatar'));assert(!result.bottom.includes('player-avatar'));
 assert(!result.top.includes('<img'));assert(!result.bottom.includes('<img'));
 const table=js.slice(js.indexOf('function tableView'),js.indexOf('function sortedCardGroups'));
 assert(!table.includes('avatarMarkup'));assert(table.includes('class="seat-name"'));
 assert(js.slice(js.indexOf('function peopleView'),js.indexOf('function chatMessage')).includes('avatarMarkup(m)'));
 assert.match(css,/game-board \.compact-seat[\s\S]*?border-radius:5px/);
});

test('Batak places four distinct seats around felt and shows trump only beside the left player',()=>{
 const r={seat:2,type:'batak',seats:[{name:'Across'},{name:'Previous'},{name:'Self'},{name:'Next'}]},g={type:'batak',phase:'play',turn:3,trump:2,trick:[],lastTrick:[],won:[0,0,0,0]};
 const ctx=vm.createContext({r,g,esc:String});vm.runInContext(source,ctx);
 const result=vm.runInContext('landscapeSeats(r,g)',ctx);
 assert.match(result.top,/batak-seat-left[^]*?Previous[^]*?KOZ: KARO[^]*?batak-seat-across[^]*?Across[^]*?batak-seat-right[^]*?Next/);
 assert.match(result.bottom,/batak-seat-bottom[^]*?Self/);
 assert.match(css,/grid-template-areas:"\. across \." "left felt right" "\. bottom \."/);
});
test('HOŞKİN renders precisely three unique seat profiles, only two opponent profiles and no duplicate felt seats',()=>{
 const r={seat:0,type:'hoskin',seats:[{name:'Oyuncu'},{name:'Robot 2'},{name:'Robot 3'}]};const ctx=vm.createContext({r,esc:String});vm.runInContext(source,ctx);
 const result=vm.runInContext('landscapeSeats(r,null)',ctx);assert.equal((result.top.match(/class="compact-seat /g)||[]).length,2);assert.equal((result.bottom.match(/class="compact-seat /g)||[]).length,1);assert(!result.top.includes('Oyuncu'));assert.match(result.bottom,/Oyuncu/);assert.match(js,/const seats=room.type==='hoskin'\?'':Array.from/);assert.match(css,/\.hoskin-board \.felt \.seat\{display:none!important\}/);
});

test('three mobile games use scoped safe-area stage, side rails and independent portrait sizing',()=>{
 const mobile=css.slice(css.indexOf('/* Mobile playing stage:'));
 assert.match(js,/data-game="\$\{esc\(room.type\)\}" data-phase=/);
 assert.match(mobile,/safe-area-inset-top/);
 assert.match(mobile,/orientation:portrait.*max-width:760px/);
 assert.match(mobile,/orientation:landscape.*max-height:580px/);
 assert.match(mobile,/grid-template-areas:"left surface right"/);
 assert.match(mobile,/grid-template-areas:"opponent board" "own board" "actions actions"/);
 assert.match(mobile,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
 assert.match(mobile,/height:clamp\(260px,calc\(var\(--stage-height\) - 232px\),640px\)/);
 assert.match(mobile,/max-height:none;aspect-ratio:auto/);
 assert.match(mobile,/grid-template-columns:minmax\(0,1fr\) minmax\(0,1.22fr\)/);
 assert.match(mobile,/overflow-x:auto;overflow-y:hidden/);
 assert.match(mobile,/card-index\{font-size:clamp\(19px,5vw,28px\)/);
 assert.match(js,/tavla-opponent-profile/);
 assert.match(js,/tavla-own-profile/);
});
