import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {hoNew,hoGameAction} from '../worker/hoskin.js';
const source=readFileSync('worker/client.js','utf8');
const helpers=source.slice(source.indexOf('let hoBidDraft=null;'),source.indexOf('function hoControls(g)'));
test('Hoşkin raise input accepts manual amounts, preserves matching draft, and resets on a new turn',()=>{
 const room={id:'r',seat:1,game:{type:'hoskin',phase:'bid',round:1,actions:4,turn:1,bid:550,rules:{minBid:550,step:10,mode:'solo'}}};
 const ctx=vm.createContext({room,esc:String});vm.runInContext(helpers,ctx);
 assert.match(vm.runInContext('hoBidMarkup(room.game)',ctx),/inputmode="numeric".*value="560"/);
 assert.match(vm.runInContext('hoBidMarkup(room.game)',ctx),/YOKUM/);
 for(const n of ['560','700','9990'])assert.equal(vm.runInContext('validHoBid('+JSON.stringify(n)+',room.game)',ctx),true);
 for(const n of ['','0','550','565','1e3','9999'])assert.equal(vm.runInContext('validHoBid('+JSON.stringify(n)+',room.game)',ctx),false);
 vm.runInContext('hoBidDraft={key:hoBidKey(room),value:"720"}',ctx);
 assert.match(vm.runInContext('hoBidMarkup(room.game)',ctx),/value="720"/);
 room.game.actions++;room.game.bid=750;
 assert.match(vm.runInContext('hoBidMarkup(room.game)',ctx),/value="760"/);
 room.game.bid=0;
 assert.match(vm.runInContext('hoBidMarkup(room.game)',ctx),/value="550".*TEKLİF VER/);
 assert.match(vm.runInContext('hoBidMarkup(room.game)',ctx),/data-bid="0" disabled/);
 assert.equal(vm.runInContext('validHoBid("650",room.game)',ctx),true);
});
test('manual 700 raise is accepted by the actual game in solo, teams and three modes',()=>{
 for(const mode of ['solo','teams','three']){
  const g=hoNew(1,{mode});for(let p=0;p<g.hands.length;p++)hoGameAction(g,p,{kind:'calc-ready'});
  hoGameAction(g,g.turn,{kind:'bid',value:650});
  hoGameAction(g,g.turn,{kind:'bid',value:700});
  assert.equal(g.bid,700);
 }
});
