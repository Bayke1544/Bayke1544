import test from 'node:test';import assert from 'node:assert/strict';import {newGame,gameAction,legalCards,validateMeld,publicGame,forcedBatakCard} from '../worker/game.js';
test('Batak: four players, all 52 cards, one complete round, hidden opponent hands',()=>{let g=newGame('batak');assert.equal(new Set(g.hands.flat()).size,52);for(let i=0;i<4;i++)gameAction(g,g.turn,{kind:'bid',value:i===0?5:0});gameAction(g,g.turn,{kind:'bid',value:0});gameAction(g,g.turn,{kind:'trump',value:0});let count=0;while(g.phase!=='done'&&count++<53){let p=g.turn;gameAction(g,p,{kind:'play',card:legalCards(g,p)[0]})}assert.equal(g.phase,'done');assert.equal(g.won.reduce((a,b)=>a+b),13);assert.equal(publicGame(g,-1).hand.length,0);assert(!('hands'in publicGame(g,0)));});
test('101 Okey: initial distribution, valid runs and sets, draw and discard',()=>{let g=newGame('okey');assert.deepEqual(g.hands.map(x=>x.length),[22,21,21,21]);assert.equal(g.hands.flat().length+g.stock.length+1,106);gameAction(g,0,{kind:'discard',card:g.hands[0][0]});gameAction(g,1,{kind:'draw',source:'stock'});assert.equal(g.hands[1].length,22);gameAction(g,1,{kind:'discard',card:g.hands[1][0]});assert.equal(g.turn,2);let mock={indicatorRank:13,indicatorColor:3};assert.equal(validateMeld([4,5,6],mock),18);assert.equal(validateMeld([4,17,30],mock),15);assert.equal(validateMeld([4,6,8],mock),null);assert.equal(validateMeld([4,56],mock,true),10)});
test('Batak auction: 5, 6, 7 and repeat raises until last bidder chooses trump',()=>{
 const g=newGame('batak');
 gameAction(g,0,{kind:'bid',value:5});
 gameAction(g,1,{kind:'bid',value:6});
 gameAction(g,2,{kind:'bid',value:7});
 gameAction(g,3,{kind:'bid',value:0});
 assert.equal(g.phase,'bid');assert.equal(g.turn,0);
 assert.throws(()=>gameAction(g,0,{kind:'bid',value:7}));
 gameAction(g,0,{kind:'bid',value:8});
 gameAction(g,1,{kind:'bid',value:0});
 assert.equal(g.turn,2);gameAction(g,2,{kind:'bid',value:0});
 assert.equal(g.phase,'bid');assert.equal(g.turn,0);assert.equal(g.bid,8);
 gameAction(g,0,{kind:'bid',value:0});assert.equal(g.phase,'trump');
 assert.throws(()=>gameAction(g,1,{kind:'trump',value:0}));
 gameAction(g,0,{kind:'trump',value:2});
 assert.equal(g.phase,'play');assert.equal(g.trump,2);assert.equal(g.turn,0);
});
test('Batak auction all pass keeps existing forced five rule',()=>{
 const g=newGame('batak');
 for(let i=0;i<4;i++)gameAction(g,g.turn,{kind:'bid',value:0});
 assert.equal(g.phase,'trump');assert.equal(g.bid,5);assert.equal(g.bidder,3);assert.equal(g.phase,'trump');
});
test('Batak exposes every live trick count to players and spectators',()=>{
 const g=newGame('batak');
 for(let i=0;i<4;i++)gameAction(g,g.turn,{kind:'bid',value:i===0?5:0});
 gameAction(g,g.turn,{kind:'bid',value:0});gameAction(g,g.turn,{kind:'trump',value:0});
 for(let i=0;i<4;i++){const p=g.turn;gameAction(g,p,{kind:'play',card:legalCards(g,p)[0]})}
 assert.equal(g.lastTrick.length,4);assert.equal(g.lastTrickWinner,g.turn);
 for(let seat=-1;seat<4;seat++)assert.deepEqual(publicGame(g,seat).won,g.won);
 while(g.phase!=='done'){const p=g.turn;gameAction(g,p,{kind:'play',card:legalCards(g,p)[0]})}
 assert.deepEqual(publicGame(g,-1).won,g.won);assert.equal(g.won.reduce((a,b)=>a+b),13);
});

test('Batak: follow suit and exceed highest led rank, or play lower if impossible',()=>{
 const g={hands:[[],[0,3,4,8,13],[],[]],trump:1,trick:[{seat:0,card:3}]};
 assert.deepEqual(legalCards(g,1),[4,8]); // lead 5, only 6 and 10
 g.trick.push({seat:2,card:7});assert.deepEqual(legalCards(g,1),[8]);
 g.trick.push({seat:3,card:12});assert.deepEqual(legalCards(g,1),[0,3,4,8]);
});
test('Batak: void led suit requires trump and overtrumping when possible',()=>{
 const g={hands:[[],[13,16,22,30],[],[]],trump:1,trick:[{seat:0,card:3}]};
 assert.deepEqual(legalCards(g,1),[13,16,22]);
 g.trick.push({seat:2,card:15});assert.deepEqual(legalCards(g,1),[16,22]);
 g.trick.push({seat:3,card:25});assert.deepEqual(legalCards(g,1),[13,16,22]);
 g.hands[1]=[30,39];assert.deepEqual(legalCards(g,1),[30,39]);
});
test('Batak rejects too-low cards at server and passes to next rightward seat',()=>{
 const g=newGame('batak');Object.assign(g,{phase:'play',turn:1,trump:1,trick:[{seat:0,card:3}],hands:[[],[1,5,14],[6,20],[8,24]]});
 assert.throws(()=>gameAction(g,1,{kind:'play',card:1}),/yükselt/);
 assert.throws(()=>gameAction(g,1,{kind:'play',card:14}),/yükselt/);
 gameAction(g,1,{kind:'play',card:5});assert.equal(g.turn,2);
 gameAction(g,2,{kind:'play',card:6});assert.equal(g.turn,3);
 gameAction(g,3,{kind:'play',card:8});assert.equal(g.turn,3);assert.equal(g.won[3],1);
});
test('Okey keeps public last discarded tile after pickup and return, all seats progress',()=>{
 for(const type of ['okey','classic']){
  const g=newGame(type);
  // use a known non-winning initial classic hand to ensure discard does not end round
  if(type==='classic'){g.hands[0]=[0,2,4,6,8,10,12,14,16,18,20,22,24,26,28]}
  const first=g.hands[0][0];gameAction(g,0,{kind:'discard',card:first});
  assert.equal(g.turn,1);assert.equal(publicGame(g,2).lastDiscard[0],first);
  gameAction(g,1,{kind:'draw',source:'discard'});
  assert.equal(g.discard[0].length,0);assert.equal(publicGame(g,-1).lastDiscard[0],first);
  gameAction(g,1,{kind:'return'});assert.equal(g.discard[0].at(-1),first);
  for(let p=1;p<=3;p++){
    gameAction(g,p,{kind:'draw',source:'stock'});const c=g.hands[p][0];gameAction(g,p,{kind:'discard',card:c});
    assert.equal(publicGame(g,0).lastDiscard[p],c);
  }
  assert.equal(g.turn,0);
 }
});

test('Batak automatic play is limited to the single legal card for the current turn',()=>{
 const g={type:'batak',phase:'play',turn:1,hands:[[],[4,14,29],[],[]],trump:1,trick:[{seat:0,card:3}]};
 assert.equal(forcedBatakCard(g,1),4);assert.equal(forcedBatakCard(g,0),null);
 g.hands[1]=[4,7,14];assert.equal(forcedBatakCard(g,1),null);
 g.hands[1]=[1,4,14];assert.equal(forcedBatakCard(g,1),4); // sole higher led-suit card
 g.hands[1]=[14,29];assert.equal(forcedBatakCard(g,1),14); // sole mandatory trump
 g.hands[1]=[29,40];assert.equal(forcedBatakCard(g,1),null);
 g.trick=[];g.hands[1]=[29];assert.equal(forcedBatakCard(g,1),29);
 g.phase='bid';assert.equal(forcedBatakCard(g,1),null);
 g.phase='play';g.type='hoskin';assert.equal(forcedBatakCard(g,1),null);
});

test('Batak maximum thirteen still requires three players to finish and the winner to confirm',()=>{
 const g=newGame('batak');gameAction(g,0,{kind:'bid',value:13});assert.equal(g.phase,'bid');
 for(let i=1;i<4;i++){assert.equal(g.turn,i);gameAction(g,i,{kind:'bid',value:0})}
 assert.equal(g.phase,'bid');assert.equal(g.turn,0);
 assert.throws(()=>gameAction(g,0,{kind:'trump',value:1}));gameAction(g,0,{kind:'bid',value:0});assert.equal(g.phase,'trump');
});

test('Batak temporary passes allow re-entry, every seat must finish even at maximum',()=>{
 const g=newGame('batak');const bid=(p,value)=>gameAction(g,p,{kind:'bid',value});
 bid(0,5);gameAction(g,1,{kind:'bid-pass'});bid(2,6);bid(3,7);bid(0,8);bid(1,9);
 bid(2,0);bid(3,0);bid(0,0);assert.equal(g.phase,'bid');assert.equal(g.turn,1);
 bid(1,13);assert.equal(g.phase,'bid');assert.equal(g.turn,1);bid(1,0);assert.equal(g.phase,'trump');assert.equal(g.bidder,1);assert.deepEqual(g.bids,[8,13,6,7]);
});
