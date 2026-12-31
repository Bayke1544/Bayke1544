import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {hoAnalysis} from '../worker/hoskin.js';
const source=readFileSync('worker/client.js','utf8');
const code=source.slice(source.indexOf('const hoSuitNames='),source.indexOf('function hoCalculationDialog'))+source.slice(source.indexOf('function hoText'),source.indexOf('function hoScorePanel'))+source.slice(source.indexOf('function sortedCardGroups'),source.indexOf('let cardSortMode='));
function fixture(){
 const original=[25,26,27,28,29],g={type:'hoskin',phase:'bury-select',bidder:0,round:1,actions:12,exchangeCards:original,hand:Array.from({length:30},(_,i)=>i),turn:0};const room={id:'room',seat:0,game:g,seats:[{name:'Oyuncu'},{name:'A'},{name:'B'}]};
 const ctx=vm.createContext({room,g,esc:String,faceMarkup:(rank,suit)=>rank+suit,render:()=>{},busy:false,hoAnalysis});vm.runInContext(code,ctx);return {g,room,ctx,run:s=>vm.runInContext(s,ctx)};
}
test('Gömü is locked through the whole auction and all start approvals; only winner can click it',()=>{
 const h=fixture();
 for(const phase of ['bid','bid-confirm','start-confirm']){h.g.phase=phase;assert.match(h.run('hoBurialCenter(g,0)'),/Kilitli/);assert.doesNotMatch(h.run('hoBurialCenter(g,0)'),/id="hoTake"/)}
 h.g.phase='bury-take';h.g.burialCount=5;assert.match(h.run('hoBurialCenter(g,0)'),/id="hoTake"/);for(const seat of [1,2,null])assert.doesNotMatch(h.run('hoBurialCenter(g,'+seat+')'),/id="hoTake"/);
});
test('All 30 cards enter the second calculation; five reversible choices and live recalculation',()=>{
 const h=fixture(),state=()=>Array.from(h.run('hoExchangeTray(g)'));
 assert.deepEqual(state(),[]);let html=h.run('hoExchangeView(g)');
 assert.match(html,/GÖMÜ SONRASI EL HESABI/);assert.match(html,/GEÇİCİ TOPLAM/);assert.match(html,/id="hoBury" disabled/);
 assert.match(html,/ELİN · 30/);assert.equal((html.match(/data-ho-exchange=/g)||[]).length,30);
 assert.match(h.run('hoControls(g)'),/hoRecalculate/);
 h.run('hoMoveExchange(25);hoMoveExchange(26);hoMoveExchange(27);hoMoveExchange(28);hoMoveExchange(29)');
 assert.deepEqual(state(),[25,26,27,28,29]);html=h.run('hoExchangeView(g)');
 assert.match(html,/id="hoBury" >/);assert.match(html,/HAZIRIM/);assert.match(html,/ELİN · 25/);
 assert.equal(h.run('hoMoveExchange(4)'),false);
 h.run('hoMoveExchange(25)');assert.equal(state().length,4);assert.match(h.run('hoExchangeView(g)'),/id="hoBury" disabled/);
 h.run('hoMoveExchange(4)');assert.deepEqual(state(),[26,27,28,29,4]);
 const expected=hoAnalysis(h.g.hand.filter(c=>!state().includes(c)));assert.deepEqual(JSON.parse(h.run('JSON.stringify(hoExchangePlan(g).analysis)')),expected);
 assert.equal(h.run('hoExchangePlan(g).trump'),expected.recommended);
 h.run('hoTrumpDraft=1');assert.equal(h.run('hoExchangePlan(g).trump'),1);
});
