import test from 'node:test';
import assert from 'node:assert/strict';
import {bgNew,bgAction,bgLegal,bgBot,bgPublic} from '../worker/tavla.js';
import {newGame,gameAction,botAction,publicGame} from '../worker/game.js';
function position(turn=0,dice=[1,2]){return {type:'tavla',phase:'play',turn,step:'move',board:Array(24).fill(0),bar:[0,0],off:[0,0],dice,remaining:[...dice],actions:0}}
function totals(g,p){return g.board.reduce((sum,n)=>sum+(p===0?Math.max(n,0):Math.max(-n,0)),0)+g.bar[p]+g.off[p]}
test('Tavla starts with 15 checkers per side, standard positions and unequal opening dice',()=>{
 const g=newGame('tavla');assert.equal(g.board[23],2);assert.equal(g.board[12],5);assert.equal(g.board[7],3);assert.equal(g.board[5],5);assert.equal(g.board[0],-2);assert.equal(g.board[11],-5);assert.equal(g.step,'opening');assert.deepEqual(g.dice,[]);assert.equal(bgLegal(g).length,0);bgAction(g,0,{kind:'roll'});assert.equal(g.step,'move');assert.notEqual(g.dice[0],g.dice[1]);assert.equal(totals(g,0),15);assert.equal(totals(g,1),15);assert.equal(publicGame(g,1-g.turn).legal.length,0);assert(bgLegal(g).length);
});
test('Bar entry is mandatory, locked points are forbidden, and blots are hit',()=>{
 const g=position(0,[2,3]);g.bar[0]=1;g.board[22]=-2;g.board[21]=-1;g.board[7]=1;g.off=[13,12];
 assert.deepEqual(bgLegal(g),[{from:-1,to:21,die:3}]);
 assert.throws(()=>bgAction(g,0,{kind:'move',from:7,to:5,die:2}));
 bgAction(g,0,{kind:'move',from:-1,to:21,die:3});assert.equal(g.bar[1],1);assert.equal(g.bar[0],0);assert.equal(g.board[21],1);
});
test('Tavla uses both dice when possible and the bigger die when only one is possible',()=>{
 const g=position(0,[1,2]);g.board[3]=1;g.board[0]=-2;g.off[0]=14;
 assert(bgLegal(g).every(m=>m.die===2));
 const h=position(0,[1,2]);h.board[1]=1;h.off[0]=14;
 // Using 1 then 2 plays both dice; immediate bear-off with 2 would waste 1.
 assert(bgLegal(h).every(m=>m.die===1));
});
test('Bearing off, doubles, passing and mars are enforced server-side',()=>{
 const g=position(0,[3]);g.board[1]=1;g.off[0]=14;g.board[10]=-15;
 bgAction(g,0,{kind:'move',from:1,to:24,die:3});
 assert.equal(g.phase,'done');assert.deepEqual(g.delta,[2,0]);assert.equal(g.off[0],15);
 const h=position(1,[4,4,4,4]);h.bar[1]=1;h.board[3]=2;h.off[1]=14;h.board[20]=-1;
 assert.equal(bgLegal(h).length,0);bgAction(h,1,{kind:'pass'});assert.equal(h.turn,0);assert.equal(h.step,'roll');
});
test('Complete robot games stay legal and preserve all 30 checkers',()=>{
 for(let i=0;i<20;i++){
  const g=newGame('tavla',i+1);
  let steps=0;while(g.phase!=='done'&&steps++<6000){const p=g.turn,a=botAction(g,p);gameAction(g,p,a);assert.equal(totals(g,0),15);assert.equal(totals(g,1),15)}
  assert.equal(g.phase,'done');assert.equal(g.off[g.winner],15);assert([1,2,3].includes(g.delta[g.winner]));
 }
});
test('Double tap uses the higher legal die, undo restores the exact position, same checker then uses the lower die',()=>{
 const g=position(0,[2,5]);g.board[7]=2;g.off=[13,15];const before=[...g.board];
 bgAction(g,0,{kind:'quick',from:7});assert.equal(g.board[2],1);assert.deepEqual(g.remaining,[2]);assert.equal(bgPublic(g,0).canUndo,true);assert.equal(bgPublic(g,1).canUndo,false);
 assert(!('undoMoves' in bgPublic(g,0)));assert.throws(()=>bgAction(g,1,{kind:'undo'}));
 bgAction(g,0,{kind:'undo'});assert.deepEqual(g.board,before);assert.deepEqual(g.remaining,[2,5]);assert.equal(bgPublic(g,0).preferSmallFrom,7);
 bgAction(g,0,{kind:'quick',from:7});assert.equal(g.board[5],1);assert.deepEqual(g.remaining,[5]);
});
test('Double dice collect all remaining legal checkers into the side tray and undo the whole collection',()=>{
 const g=position(0,[3,3,3,3]);g.dice=[3,3];g.board[2]=5;g.off=[10,15];const board=[...g.board];
 bgAction(g,0,{kind:'quick',from:2});assert.equal(g.off[0],14);assert.equal(g.board[2],1);assert.equal(g.turn,1);assert.equal(g.step,'roll');assert(bgPublic(g,0).canUndo);
 bgAction(g,0,{kind:'undo'});assert.deepEqual(g.board,board);assert.equal(g.off[0],10);assert.deepEqual(g.remaining,[3,3,3,3]);assert.equal(g.turn,0);
 bgAction(g,0,{kind:'quick',from:2});bgAction(g,1,{kind:'roll'});assert.throws(()=>bgAction(g,0,{kind:'undo'}));
 const h=position(0,[2,2]);h.dice=[2,2];h.board[1]=3;h.off=[12,15];bgAction(h,0,{kind:'quick',from:1});assert.equal(h.off[0],14);assert.equal(h.board[1],1);
});
test('Double tap cannot enter a blocked point or collect before all checkers are home',()=>{
 const g=position(0,[1,3]);g.board[23]=1;g.board[2]=1;g.board[20]=-2;g.board[22]=-2;g.off=[13,11];assert.throws(()=>bgAction(g,0,{kind:'quick',from:23}));
 bgAction(g,0,{kind:'quick',from:2});assert.equal(g.off[0],13);
});
test('New Tavla waits for confirmation, permits rollback and refuses the opponent until confirmed',()=>{
 const g={...position(0,[3]),confirmTurn:true};g.board[3]=1;g.off=[14,15];
 bgAction(g,0,{kind:'quick',from:3});assert.equal(g.step,'confirm');assert.equal(g.turn,0);assert(bgPublic(g,0).canUndo);assert.throws(()=>bgAction(g,1,{kind:'roll'}));
 bgAction(g,0,{kind:'undo'});assert.equal(g.board[3],1);bgAction(g,0,{kind:'quick',from:3});bgAction(g,0,{kind:'confirm'});assert.equal(g.turn,1);assert.equal(g.step,'roll');assert(!bgPublic(g,0).canUndo);
});
test('Last checker also waits for winning confirmation',()=>{
 const g={...position(0,[3]),confirmTurn:true};g.board[2]=1;g.off=[14,1];g.board[12]=-14;
 bgAction(g,0,{kind:'quick',from:2});assert.equal(g.phase,'play');assert.equal(g.step,'confirm');bgAction(g,0,{kind:'undo'});assert.equal(g.off[0],14);
 bgAction(g,0,{kind:'quick',from:2});bgAction(g,0,{kind:'confirm'});assert.equal(g.phase,'done');assert.deepEqual(g.delta,[1,0]);
});
