import test from 'node:test';import assert from 'node:assert/strict';import {newGame,gameAction,publicGame,botAction} from '../worker/game.js';import {hoMeld,hoLegal,hoTrickWinner,hoFinalize,hoPower,hoPoints,hoRank,hoAnalysis,hoRanking,hoOptions} from '../worker/hoskin.js';
const ready=g=>{for(const p of [2,0,1])gameAction(g,p,{kind:'calc-ready'});return g};
test('HOŞKİN: 3 × 25, 5 hidden, 550 minimum, raise, take and bury, 25 tricks and buried cards excluded',()=>{
 let g=newGame('hoskin',1);assert.equal(new Set([...g.hands.flat(),...g.burial]).size,80);assert.deepEqual(g.hands.map(h=>h.length),[25,25,25]);assert.equal(g.burial.length,5);assert(!('burial' in publicGame(g,1)));assert.equal(publicGame(g,1).burialCount,5);ready(g);
 assert.throws(()=>gameAction(g,0,{kind:'bury-take'}),/İhale bitmeden/);assert.throws(()=>gameAction(g,0,{kind:'bid',value:0}));gameAction(g,0,{kind:'bid',value:550});assert.throws(()=>gameAction(g,1,{kind:'bury-take'}),/İhale bitmeden/);gameAction(g,1,{kind:'bid',value:570});gameAction(g,2,{kind:'bid',value:0});gameAction(g,0,{kind:'bid',value:0});assert.equal(g.phase,'bid');assert.equal(g.bidder,1);
 assert.throws(()=>gameAction(g,1,{kind:'bury-take'}));assert.throws(()=>gameAction(g,0,{kind:'confirm-bid'}));gameAction(g,1,{kind:'bid',value:0});assert.equal(g.phase,'start-confirm');
 gameAction(g,2,{kind:'begin'});assert.throws(()=>gameAction(g,2,{kind:'begin'}));gameAction(g,0,{kind:'begin'});assert.throws(()=>gameAction(g,1,{kind:'bury-take'}));assert.equal(g.phase,'start-confirm');gameAction(g,1,{kind:'begin'});assert.equal(g.phase,'bury-take');
 assert.throws(()=>gameAction(g,0,{kind:'bury-take'}));gameAction(g,1,{kind:'bury-take'});assert.equal(g.hands[1].length,30);assert(!('burial' in publicGame(g,0)));assert.throws(()=>gameAction(g,1,{kind:'bury',cards:g.hands[1].slice(0,4)}));gameAction(g,1,{kind:'bury',cards:g.hands[1].slice(0,5)});assert.equal(g.hands[1].length,25);
 gameAction(g,1,{kind:'trump',value:1});assert.equal(g.phase,'play');assert.equal(g.turn,1);assert.throws(()=>gameAction(g,0,{kind:'play',card:g.hands[0][0]}));for(let i=0;i<75;i++){let p=g.turn;gameAction(g,p,{kind:'play',card:hoLegal(g,p)[0]})}assert.equal(g.phase,'done');assert.equal(g.won.reduce((a,b)=>a+b),25);assert.equal(g.cardPoints.reduce((a,b)=>a+b),500-g.burial.reduce((a,c)=>a+hoPoints[hoRank(c)],0));assert.equal(publicGame(g,-1).hand.length,0)
});
test('Normal suits need not beat; trump leads must beat; void led group allows any trump, then any card',()=>{
 let g=newGame('hoskin',1);g.phase='play';g.trump=0;g.hands[0]=[0,1,3,4,5,6,9,10];
 g.trick=[{seat:1,card:23}];assert.deepEqual(hoLegal(g,0),[0,1,4]);
 g.trick=[{seat:1,card:29}];assert.deepEqual(hoLegal(g,0),[5,6,9]);
 g.trick=[{seat:1,card:16},{seat:2,card:4}];assert.deepEqual(hoLegal(g,0),[0,1,3,4]);
 g.hands[0]=[5,9,10];assert.deepEqual(hoLegal(g,0),[5,9,10]);assert(hoPower(3)<hoPower(0)&&hoPower(0)<hoPower(1)&&hoPower(1)<hoPower(2)&&hoPower(2)<hoPower(4));
});
test('Hoşkin scoring retains meld categories and failed contract',()=>{assert.equal(hoMeld([1,10],0).points,40);assert.equal(hoMeld([4,9,14,19],0).points,100);assert.equal(hoMeld([1,2],0).points,40);assert.equal(hoMeld([0,1,2,3,4],0).points,150);let g=newGame('hoskin',1);g.bidder=0;g.bid=550;g.meldPoints=[50,10,100];g.cardPoints=[150,100,250];g.won=[1,1,1];hoFinalize(g);assert.deepEqual(g.delta,[-550,110,350]);});
test('All robot HOŞKİN games advance through every phase and keep 80 physical cards',()=>{for(let k=0;k<4;k++){let g=newGame('hoskin',k+1),steps=0;while(g.phase!=='done'&&steps++<200){gameAction(g,g.turn,botAction(g,g.turn))}assert.equal(g.phase,'done');assert.equal(g.cardPoints.reduce((a,b)=>a+b),500-g.burial.reduce((a,c)=>a+hoPoints[hoRank(c)],0));}});
test('Private burial exchange accepts zero, one, or all five swaps, preserving every physical card',()=>{
 for(const swapCount of [0,1,5]){
  const g=ready(newGame('hoskin',1)),originalHand=[...g.hands[0]],originalBurial=[...g.burial];
  gameAction(g,0,{kind:'bid',value:550});gameAction(g,1,{kind:'bid',value:0});gameAction(g,2,{kind:'bid',value:0});
  assert.equal(g.phase,'bid');assert.throws(()=>gameAction(g,0,{kind:'bury-take'}));gameAction(g,0,{kind:'bid',value:0});
  for(const p of [1,2,0])gameAction(g,p,{kind:'begin'});
  for(const seat of [-1,0,1,2])assert(!('exchangeCards' in publicGame(g,seat)));
  gameAction(g,0,{kind:'bury-take'});assert.deepEqual(publicGame(g,0).exchangeCards,originalBurial);
  for(const seat of [-1,1,2]){const pub=publicGame(g,seat);assert(!('exchangeCards' in pub));assert(!('originalBurial' in pub));assert(!('burial' in pub));}
  const chosen=[...originalBurial.slice(swapCount),...originalHand.slice(0,swapCount)];
  assert.throws(()=>gameAction(g,0,{kind:'bury',cards:[...chosen.slice(1),chosen[1]]}));
  assert.throws(()=>gameAction(g,0,{kind:'bury',cards:[...chosen,originalHand.at(-1)]}));
  assert.throws(()=>gameAction(g,0,{kind:'bury',cards:chosen,trump:4}));gameAction(g,0,{kind:'bury',cards:chosen,trump:2});assert.equal(g.hands[0].length,25);assert.deepEqual(g.burial,chosen);
  assert.equal(new Set([...g.hands.flat(),...g.burial]).size,80);
  assert(originalBurial.slice(0,swapCount).every(c=>g.hands[0].includes(c)));assert(originalHand.slice(0,swapCount).every(c=>!g.hands[0].includes(c)));
  assert(!('exchangeCards' in publicGame(g,0)));assert.equal(g.trump,2);
  assert.equal(g.phase,'play');assert.equal(g.turn,0);gameAction(g,0,{kind:'play',card:g.hands[0][0]});assert.equal(g.trick.length,1);
 }
});
test('Every completed HOŞKİN trick publicly credits only its winner with exact card points and three captured cards',()=>{
 const g=newGame('hoskin',1);Object.assign(g,{phase:'play',turn:0,bid:550,bidder:0,trump:0,hands:[[4,12],[0,13],[3,14]],declared:[true,true,true],meldPoints:[100,50,0]});
 gameAction(g,0,{kind:'play',card:4});gameAction(g,1,{kind:'play',card:0});assert.deepEqual(g.cardPoints,[0,0,0]);
 gameAction(g,2,{kind:'play',card:3});assert.equal(g.lastTrickWinner,0);assert.equal(g.lastTrickPoints,23);assert.deepEqual(g.cardPoints,[23,0,0]);assert.deepEqual(g.won,[1,0,0]);
 for(const seat of [-1,0,1,2]){const p=publicGame(g,seat);assert.deepEqual(p.cardPoints,g.cardPoints);assert.deepEqual(p.won,g.won);assert.equal(p.lastTrickPoints,23);}
});

test('Three-seat auctions open at a minimum of 550, with 10-point increments',()=>{
 for(let round=1;round<=3;round++){const g=ready(newGame('hoskin',round,{minBid:350}));const p=g.turn;assert.equal(g.rules.minBid,550);assert.equal(botAction(g,p).value,550);assert.throws(()=>gameAction(g,p,{kind:'bid',value:350}));assert.throws(()=>gameAction(g,p,{kind:'bid',value:540}));gameAction(g,p,{kind:'bid',value:560});assert.throws(()=>gameAction(g,g.turn,{kind:'bid',value:565}));gameAction(g,g.turn,{kind:'bid',value:570});assert.equal(g.bid,570);}
});

test('Pre-auction readiness is independent, private, and mandatory',()=>{
 const g=newGame('hoskin',2);assert.equal(g.phase,'prebid');assert.equal(g.rules.target,4550);
 assert.throws(()=>gameAction(g,1,{kind:'bid',value:550}));
 for(let p=0;p<3;p++){
  const own=publicGame(g,p);assert.deepEqual(own.analysis,hoAnalysis(g.hands[p]));assert.equal(own.analysis.plans.length,4);
  for(const plan of own.analysis.plans)for(const group of plan.groups)assert(group.cards.every(c=>g.hands[p].includes(c)));
 }
 assert(!('analysis' in publicGame(g,-1)));gameAction(g,2,{kind:'calc-ready'});assert.throws(()=>gameAction(g,2,{kind:'calc-ready'}));
 gameAction(g,0,{kind:'calc-ready'});assert.equal(g.phase,'prebid');gameAction(g,1,{kind:'calc-ready'});
 assert.equal(g.phase,'bid');assert.equal(g.turn,1);assert(!('analysis' in publicGame(g,0)));
});
test('Calculation matches existing scoring including 150 and 300 runs and duplicate cards',()=>{
 for(const hand of [[0,1,2,3,4],[0,1,2,3,4,20,21,22,23,24],[1,10,21,30],[4,9,14,19],[0,1,2,3,4,6,7,11,12,16,17]]){
  const a=hoAnalysis(hand);for(const p of a.plans){assert.equal(p.points,hoMeld(hand,p.trump).points);assert.equal(p.points,p.groups.reduce((v,x)=>v+x.points,0));assert(p.groups.every(x=>x.cards.length===x.ids.length*x.count*(x.qty||1)));}
  assert.equal(a.plans[a.recommended].points,Math.max(...a.plans.map(x=>x.points)));
 }
 assert.equal(hoAnalysis([0,1,2,3,4]).plans[0].groups[0].points,150);
 assert.equal(hoAnalysis([0,1,2,3,4,20,21,22,23,24]).plans[0].groups[0].points,300);
});
test('Match target and final ranking use totals at round end',()=>{
 for(const target of [3550,4550,5550]){assert.equal(hoOptions({target}).target,target);assert.equal(hoRanking([target-1,0,0],target),null);assert.deepEqual(hoRanking([target,target+100,target-50],target).map(x=>x.seat),[1,0,2]);}
});
test('Three modes preserve 80 unique cards and four-player games complete without burial',()=>{
 for(const mode of ['three','solo','teams']){
  const g=newGame('hoskin',1,{mode,target:3550});
  const n=mode==='three'?3:4,size=n===3?25:20;
  assert.equal(g.rules.players,n);assert.equal(g.rules.teams,mode==='teams');assert.equal(g.rules.mode,mode);
  assert.equal(g.hands.length,n);assert(g.hands.every(h=>h.length===size));assert.equal(g.burial.length,n===3?5:0);
  assert.equal(new Set([...g.hands.flat(),...g.burial]).size,80);
  for(let i=n-1;i>=0;i--)gameAction(g,i,{kind:'calc-ready'});
  assert.equal(g.phase,'bid');gameAction(g,0,{kind:'bid',value:550});for(let i=1;i<n;i++)gameAction(g,i,{kind:'bid',value:0});
  assert.equal(g.phase,'bid');gameAction(g,0,{kind:'bid',value:0});for(let i=n-1;i>=0;i--)gameAction(g,i,{kind:'begin'});
  assert.equal(g.phase,n===3?'bury-take':'trump');let steps=0;
  while(g.phase!=='done'&&steps++<150)gameAction(g,g.turn,botAction(g,g.turn));
  assert.equal(g.phase,'done');assert.equal(g.won.reduce((a,b)=>a+b),size);
  if(n===4)assert.equal(g.cardPoints.reduce((a,b)=>a+b),500);
  if(mode==='teams'){assert.equal(g.delta[0],g.delta[2]);assert.equal(g.delta[1],g.delta[3]);}
 }
 assert.deepEqual(hoRanking([4500,4600,4500,4600],4550,true),[{seat:1,partner:3,score:4600,rank:1},{seat:0,partner:2,score:4500,rank:2}]);
});

test('Hoşkin first equal trump or lead-suit rank wins; off-suit ace cannot take a trick',()=>{
 const t=cards=>cards.map((card,seat)=>({seat,card}));
 assert.equal(hoTrickWinner(t([3,23,43,63]),0),0); // identical trump tens
 assert.equal(hoTrickWinner(t([7,27,47,67]),0),0); // equal heart kings, no trump
 assert.equal(hoTrickWinner(t([6,7,19,27]),0),1); // heart queen, king, club ace, king
 assert.equal(hoTrickWinner(t([6,27,3,7]),0),2); // any trump beats a non-trump king
 assert.equal(hoTrickWinner(t([3,23,4,63]),0),2); // higher trump beats first ten
 assert.equal(hoTrickWinner(t([6,7,19]),0),1); // three players
 const g=newGame('hoskin',1,{mode:'solo'});g.phase='play';g.trump=0;g.turn=0;g.bidder=0;g.bid=550;
 g.hands=[[6,11],[7,12],[19,16],[27,17]];
 [6,7,19,27].forEach((card,seat)=>gameAction(g,seat,{kind:'play',card}));
 assert.equal(g.lastTrickWinner,1);assert.equal(g.turn,1);assert.equal(g.won[1],1);
});

test('Hoşkin bidders may raise repeatedly over multiple circuits until they say TAMAM',()=>{
 for(const mode of ['solo','teams','three']){
 const g=newGame('hoskin',1,{mode});for(let i=0;i<g.hands.length;i++)gameAction(g,i,{kind:'calc-ready'});
 const n=g.hands.length;
 for(let i=0;i<n*2;i++){assert.equal(g.phase,'bid');gameAction(g,g.turn,{kind:'bid',value:550+i*10})}
 const winner=g.bidder;for(let i=0;i<n-1;i++)gameAction(g,g.turn,{kind:'bid',value:0});
 assert.equal(g.phase,'bid');assert.equal(g.turn,winner);gameAction(g,winner,{kind:'bid',value:0});assert.equal(g.phase,'start-confirm');
 }
});

test('Exact four-player PAS re-entry sequence; all offers persist; final player can keep raising',()=>{
 for(const mode of ['solo','teams']){
  const g=newGame('hoskin',1,{mode});for(let i=0;i<4;i++)gameAction(g,i,{kind:'calc-ready'});
  const raise=(seat,value)=>{assert.equal(g.turn,seat);gameAction(g,seat,{kind:'bid',value})};
  const pass=seat=>gameAction(g,seat,{kind:'bid-pass'});
  raise(0,600);pass(1);raise(2,630);raise(3,680);
  raise(0,700);raise(1,710);raise(2,750);pass(3);
  assert.deepEqual(publicGame(g,-1).bids,[700,710,750,680]);
  assert.deepEqual(g.bidStatus,['raise','raise','raise','pass']);
  raise(0,0);raise(1,760);raise(2,770);raise(3,0);
  raise(1,0);assert.equal(g.phase,'bid');assert.equal(g.turn,2);
  raise(2,780);assert.equal(g.turn,2);assert.equal(g.phase,'bid');
  raise(2,0);assert.equal(g.phase,'start-confirm');assert(g.passed.every(Boolean));assert.equal(g.bid,780);assert.equal(g.bidder,2);
  assert.deepEqual(publicGame(g,0).bids,[700,760,780,680]);
 }
});

test('Three players: Temporary PAS leaves seat eligible; completed high offer remains standing',()=>{
 const g=ready(newGame('hoskin',1,{mode:'three'}));
 gameAction(g,0,{kind:'bid',value:600});gameAction(g,1,{kind:'bid-pass'});gameAction(g,2,{kind:'bid',value:650});
 gameAction(g,0,{kind:'bid',value:0});gameAction(g,1,{kind:'bid',value:670});gameAction(g,2,{kind:'bid',value:680});
 gameAction(g,1,{kind:'bid-pass'});gameAction(g,2,{kind:'bid',value:0});assert.equal(g.phase,'bid');assert.equal(g.turn,1);
 gameAction(g,1,{kind:'bid',value:0});assert.equal(g.phase,'start-confirm');assert.equal(g.bidder,2);assert.equal(g.bid,680);
 assert.deepEqual(g.bids,[600,670,680]);
});
