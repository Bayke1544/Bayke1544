import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame,gameAction,publicGame,botAction} from '../worker/game.js';
import {okeyOpeningMinimum,okeyIsWorkable,placedOkeyMeld,okeyMeldExtension} from '../worker/okey-rules.js';
const groups=[[10,11,12],[23,24,25],[36,37,38]],opening=108;
const mock=(rules={})=>Object.assign(newGame('okey',1,rules),{indicatorRank:1,indicatorColor:3,turn:0,step:'discard',hands:[[...groups.flat(),0],[],[],[]],stock:[],melds:[],opened:[null,null,null,null],openingValues:[null,null,null,null]});
test('101 normal: all four players may open at 101 or above; full groups and opening scores are public',()=>{
 const g=mock();
 for(let i=0;i<4;i++){g.turn=i;g.step='discard';g.hands[i]=[...groups.flat().map(c=>i%2?c+52:c),0];const actual=groups.map(x=>x.map(c=>i%2?c+52:c));gameAction(g,i,{kind:'open',mode:'sets',groups:actual});assert.equal(g.openingValues[i],opening);}
 assert.equal(publicGame(g,-1).melds.length,12);
});
test('Katlamalı: each single player must beat highest actual opening, not later added stones',()=>{
 const g=mock({escalating:true});gameAction(g,0,{kind:'open',groups});g.turn=1;g.hands[1]=[...groups.flat().map(c=>c+52),0];assert.equal(okeyOpeningMinimum(g,1),109);
 assert.throws(()=>gameAction(g,1,{kind:'open',groups:groups.map(x=>x.map(c=>c+52))}),/109/);
 const larger=[...groups.map(x=>x.map(c=>c+52)),[4,5,6]];g.hands[1]=[...larger.flat(),0];gameAction(g,1,{kind:'open',groups:larger});assert.equal(g.openingValues[1],126);assert.equal(okeyOpeningMinimum(g,2),127);
});
test('Eşli katlamalı: teammate can still open at 101; opposing team must exceed highest declared score',()=>{
 const g=mock({escalating:true,teams:true});gameAction(g,0,{kind:'open',groups});
 assert.equal(okeyOpeningMinimum(g,1),109);assert.equal(okeyOpeningMinimum(g,2),101);
 g.turn=2;g.hands[2]=[...groups.flat().map(c=>c+52),0];gameAction(g,2,{kind:'open',groups:groups.map(x=>x.map(c=>c+52))});assert.equal(okeyOpeningMinimum(g,3),109);
 g.openingValues[2]=140;assert.equal(okeyOpeningMinimum(g,1),141);g.opened[1]='sets';assert.equal(okeyOpeningMinimum(g,3),101);
});
test('Workable tile penalty is 101 per discard even if not opened; another player filling slot clears marker',()=>{
 const g=mock();const cards=[5,18,31];g.melds=[{seat:2,cards,pair:false,layout:placedOkeyMeld(cards,g)}];g.hands[0]=[44,96,0];assert(okeyIsWorkable(44,g));assert(okeyIsWorkable(96,g));
 g.opened[1]='sets';g.turn=1;g.hands[1]=[96,1];gameAction(g,1,{kind:'extend',index:0,card:96});assert(!okeyIsWorkable(44,g));assert.equal(g.melds[0].cards.length,4);
 g.turn=0;gameAction(g,0,{kind:'discard',card:44});assert.equal(g.discardPenalties[0],0);
 g.turn=0;g.step='discard';g.hands[0]=[2,20];g.melds.push({seat:3,cards:[3,4,5],pair:false,layout:placedOkeyMeld([3,4,5],g)});assert(okeyIsWorkable(2,g));gameAction(g,0,{kind:'discard',card:2});assert.equal(g.discardPenalties[0],101);
 g.turn=0;g.step='draw';gameAction(g,0,{kind:'draw',source:'stock'});assert.equal(g.delta[0],303);
});
test('Real joker has fixed represented position after opening; cannot silently shift to accept a duplicate',()=>{
 const g=mock();const layout=placedOkeyMeld([3,5,40],g);assert.equal(layout.kind,'run');assert.deepEqual(layout.slots.map(x=>x.rank),[4,5,6]);assert.equal(okeyMeldExtension({cards:[3,5,40],layout},4,g),null);assert(okeyMeldExtension({cards:[3,5,40],layout},6,g));
});
test('Normal and escalating 101 do not change classic Okey rules',()=>{
 const g=newGame('classic',1,{escalating:true});assert.equal(g.rules.escalating,false);
});

test('Pair opening accepts five or more distinct pairs, rejects four and leaves a discard in all 101 variants',()=>{
 const pairs=[[0,52],[13,65],[26,78],[1,53],[14,66],[2,54],[15,67],[27,79]];
 for(const rules of [{},{escalating:true},{teams:true,escalating:true}]){
  const g=mock(rules);g.hands[0]=[...pairs.flat(),6];g.openingValues[1]=250;g.opened[1]='sets';
  assert.throws(()=>gameAction(g,0,{kind:'open',mode:'pairs',groups:pairs.slice(0,4)}),/beş çift/);
  assert.throws(()=>gameAction(g,0,{kind:'open',mode:'pairs',groups:[...pairs.slice(0,4),pairs[0]]}),/Geçersiz/);
  gameAction(g,0,{kind:'open',mode:'pairs',groups:pairs.slice(0,5)});
  assert.equal(g.opened[0],'pairs');assert.equal(g.openingValues[0],null);assert.equal(g.melds.length,5);
  assert.equal(publicGame(g,1).melds.filter(m=>m.pair).length,5);
  const x=mock(rules);x.hands[0]=[...pairs.flat(),6];gameAction(x,0,{kind:'open',mode:'pairs',groups:pairs});assert.equal(x.melds.length,8);
  const y=mock();y.hands[0]=pairs.slice(0,5).flat();assert.throws(()=>gameAction(y,0,{kind:'open',mode:'pairs',groups:pairs.slice(0,5)}),/Geçersiz/);
 }
});
test('Robot can choose five valid pairs when it cannot meet the series opening threshold',()=>{
 const g=mock({escalating:true});g.openingValues[1]=500;g.opened[1]='sets';
 g.hands[0]=[0,52,13,65,26,78,1,53,14,66,2];const action=botAction(g,0);
 assert.equal(action.kind,'open');assert.equal(action.mode,'pairs');assert.equal(action.groups.length,5);
 gameAction(g,0,action);assert.equal(g.opened[0],'pairs');
});
