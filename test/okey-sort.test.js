import test from 'node:test';
import assert from 'node:assert/strict';
import {arrangeOkey,okeyOpeningPlan,okeyRackLayout,classicWinning,classicDiscardOptions,okeyTapIsDouble} from '../worker/okey-sort.js';
import {validateMeld,validateClassicMeld} from '../worker/okey-rules.js';
import {newGame,gameAction,publicGame,botAction} from '../worker/game.js';
const g={indicatorColor:3,indicatorRank:12,type:'okey'};
test('Okey automatic groups preserve physical IDs, form legal groups and lay out 22 slots',()=>{
 const h=[0,1,2,7,8,9,13,14,15,52,53,54,65,66,67,26,39,104,5,18,31,44];
 const p=arrangeOkey(h,g,'sets');
 assert(p.groups.length>=3);assert(p.groups.every(c=>validateMeld(c,g)!==null));
 assert.deepEqual([...p.groups.flat(),...p.leftovers].sort((a,b)=>a-b),[...h].sort((a,b)=>a-b));
 const layout=okeyRackLayout(p,11);assert.equal(layout.length,22);assert.deepEqual(layout.filter(Boolean).map(x=>x.card).sort((a,b)=>a-b),[...h].sort((a,b)=>a-b));
 assert.equal(p.value,p.groups.reduce((n,c)=>n+validateMeld(c,g),0));
});
test('pair arrangement handles physical duplicates, joker and opening constraints',()=>{
 const h=[0,52,1,53,2,54,3,55,4,56,5,57,51,15,16,17,18,19,20,21,22,23];
 const p=arrangeOkey(h,g,'pairs');assert(p.groups.length>=5);assert(p.groups.every(x=>validateMeld(x,g,true)!==null));
 const open=okeyOpeningPlan(p,{...g,fromDiscard:true,takenTile:52},h,'pairs');
 assert(open.canOpen);assert(open.groups.flat().includes(52));assert(open.groups.flat().length<h.length);
});
test('a wildcard is positioned in the gap in a run',()=>{
 const p=arrangeOkey([8,10,51],g,'sets');assert.deepEqual(p.groups,[[8,51,10]]);
});
test('classic Okey exact-cover winning hands, seven pairs, high 1 rule and non-winners',()=>{
 const cg={...g,type:'classic'};
 const sets=[0,1,2,13,14,15,26,27,28,29,39,40,41,42];
 assert.equal(classicWinning(sets,cg),'sets');
 assert.equal(classicWinning([0,52,1,53,2,54,3,55,4,56,5,57,6,58],cg),'pairs');
 assert.equal(validateClassicMeld([11,12,0],cg),26);
 assert.equal(validateClassicMeld([12,0,1],cg),null);
 assert.equal(classicWinning([0,4,7,13,16,21,26,32,36,39,43,47,50,58],cg),null);
 assert.equal(classicDiscardOptions([...sets,6],cg).get(6),'sets');
});
test('normal Okey 14/15 tiles, left draw/return and stock draw, no private taken ID leakage',()=>{
 const x=newGame('classic');assert.deepEqual(x.hands.map(h=>h.length),[15,14,14,14]);assert.equal(x.stock.length,48);
 const c=x.hands[0][0];gameAction(x,0,{kind:'discard',card:c});assert.equal(x.turn,1);
 gameAction(x,1,{kind:'draw',source:'discard'});assert.equal(publicGame(x,1).takenTile,c);assert.equal(publicGame(x,0).takenTile,null);assert.equal(publicGame(x,-1).takenTile,null);
 gameAction(x,1,{kind:'return'});assert.equal(x.hands[1].length,14);assert.equal(x.discard[0].at(-1),c);
 gameAction(x,1,{kind:'draw',source:'stock'});assert.equal(x.hands[1].length,15);
 assert.throws(()=>gameAction(x,1,{kind:'open',groups:[]}));
});
test('classic normal or double-OK discard validates server-side, scoring and winner are public',()=>{
 const x=newGame('classic');x.indicatorColor=3;x.indicatorRank=12;
 const winning=[0,1,2,13,14,15,26,27,28,29,39,40,41,42];x.hands[0]=[...winning,51];
 gameAction(x,0,{kind:'discard',card:51});assert.equal(x.phase,'done');assert.equal(x.winner,0);assert.deepEqual(x.delta,[4,0,0,0]);assert.equal(publicGame(x,-1).winningHand.length,14);
 const y=newGame('classic');y.indicatorColor=3;y.indicatorRank=12;y.hands[0]=[0,52,1,53,2,54,3,55,4,56,5,57,6,58,7];
 assert.equal(botAction(y,0).kind,'finish');gameAction(y,0,{kind:'finish',card:7});assert.equal(y.finishMode,'pairs');assert.equal(y.delta[0],4);
});
test('double tap is restricted to the same target and a short interval',()=>{
 assert(okeyTapIsDouble({key:'pile-stock',at:100},'pile-stock',450));
 assert(!okeyTapIsDouble({key:'tile-1',at:100},'tile-2',200));
 assert(!okeyTapIsDouble({key:'tile-1',at:100},'tile-1',550));
});

test('balanced rack keeps all tiles in two nearly equal rows',()=>{
 const plan={groups:[[0,1,2],[13,14,15,16],[26,27,28]],leftovers:[3,4,5,6,7,8,9,10,11,12,17]};
 const cells=okeyRackLayout(plan,13,true);
 assert.equal(cells.length,26);assert.equal(cells.filter(Boolean).length,21);
 assert(Math.abs(cells.slice(0,13).filter(Boolean).length-cells.slice(13).filter(Boolean).length)<=1);
});

test('Colour rack puts three intact colour groups above the fourth when space allows',async()=>{
 const {okeyColorRackLayout}=await import('../worker/okey-sort.js');
 const g={type:'classic',indicatorColor:3,indicatorRank:10};
 const ids=[0,1,2,13,14,15,26,27,28,39,40,41,42,43,44];const plan={groups:[],leftovers:ids};
 const slots=okeyColorRackLayout(plan,g,10);
 assert.equal(slots.length,20);assert.equal(slots.filter(Boolean).length,15);
 assert.equal(new Set(slots.filter(Boolean).map(x=>x.card)).size,15);
 assert.equal(new Set(slots.slice(0,10).filter(Boolean).map(x=>Math.floor(x.card/13))).size,3);
 assert.equal(new Set(slots.slice(10).filter(Boolean).map(x=>Math.floor(x.card/13))).size,1);
});
test('Colored Okey deducts by finish color and respects partners',()=>{
 for(let color=0;color<4;color++){for(const teams of [false,true]){
  const g=newGame('classic',1,{colored:true,teams});g.indicatorColor=(color+1)%4;g.indicatorRank=12;
  const ids=Array.from({length:7},(_,i)=>[color*13+i,color*13+i+52]).flat();const out=(color+1)%4*13+8;g.hands[0]=[...ids,out];gameAction(g,0,{kind:'finish',card:out});
  const n=[8,4,8,4][color];assert.deepEqual(g.delta,teams?[n,-n,n,-n]:[n,-n,-n,-n]);assert.equal(g.finishColor,color)
 }}
});
test('Indicator holder only exists for indicator variant and actually owns matching tile',()=>{
 for(let i=0;i<30;i++){const g=newGame('classic',1,{indicator:true});if(g.indicatorHolder>=0)assert(g.hands[g.indicatorHolder].some(c=>c<104&&c%13===g.indicator%13&&Math.floor(c/13)%4===g.indicatorColor))}
 assert.equal(newGame('classic').indicatorHolder,-1)
});
