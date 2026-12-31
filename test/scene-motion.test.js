import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {sceneEvents,changedCheckerPoints} from '../worker/scene-motion.js';
import {validateMeld,okeyIsWorkable} from '../worker/okey-rules.js';
test('scene animations are driven only by new accepted events, not replayed on polling',()=>{
 const previous={id:'a',game:{round:1,startedAt:1,soundSeq:2}};
 const next={id:'a',game:{round:1,startedAt:1,soundSeq:3,soundEvents:[{seq:2,kind:'roll'},{seq:3,kind:'move'}]}};
 assert.deepEqual(sceneEvents(previous,next),[{seq:3,kind:'move'}]);
 assert.deepEqual(sceneEvents(next,next),[]);
 assert.deepEqual(sceneEvents(previous,{...next,id:'b'}),[]);
});
test('checker animation identifies public source, destination and side trough',()=>{
 const before={board:Array(24).fill(0),off:[0,0],bar:[0,0]};
 before.board[5]=2;const after=structuredClone(before);after.board[5]=1;after.board[2]=1;
 assert.deepEqual(changedCheckerPoints(before,after,0),{from:[5],to:[2]});
 after.board[2]=0;after.off[0]=1;
 assert.deepEqual(changedCheckerPoints(before,after,0),{from:[5],to:[24]});
});
test('red dots distinguish tiles that can extend actual table melds, without changing rules',()=>{
 const client=readFileSync('worker/client.js','utf8');
 const source=client.slice(client.indexOf('function okeyWorkable'),client.indexOf('function rackPlan'));
 const g={type:'okey',indicatorColor:3,indicatorRank:10,melds:[{pair:false,cards:[0,1,2]}]};
 const ctx=vm.createContext({g,validateMeld,okeyIsWorkable,selected:[],esc:String});
 vm.runInContext(source,ctx);
 assert.equal(vm.runInContext('okeyWorkable(3,g)',ctx),true);
 assert.equal(vm.runInContext('okeyWorkable(8,g)',ctx),false);
 assert.match(vm.runInContext('tile(3,g,true)',ctx),/workable-tile.*işler taş/);
 assert.doesNotMatch(vm.runInContext('tile(8,g,true)',ctx),/workable-tile/);
 assert.equal(vm.runInContext("okeyWorkable(3,{...g,type:'classic'})",ctx),false);
});

test('card dealing divides every visible hand into eight audible waves',async()=>{
 const {hoDealWave,HO_DEAL_BEATS,HO_DEAL_FLIGHT,HO_DEAL_INTERVAL,CARD_SHUFFLE_MS}=await import('../worker/scene-motion.js');
 for(const count of [20,25]){const waves=Array.from({length:count},(_,i)=>hoDealWave(i,count));assert.equal(waves[0],0);assert.equal(waves.at(-1),HO_DEAL_BEATS-1);assert.equal(new Set(waves).size,8);}
 assert(HO_DEAL_FLIGHT+7*HO_DEAL_INTERVAL<1500);assert(CARD_SHUFFLE_MS+HO_DEAL_FLIGHT+7*HO_DEAL_INTERVAL<3000);
});
