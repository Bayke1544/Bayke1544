import {bgNew,bgAction,bgBot,bgPublic} from './tavla.js';
import {okeyTile,validateMeld,okeyOpeningMinimum,placedOkeyMeld,okeyMeldExtension,okeyIsWorkable} from './okey-rules.js';
import {classicWinning,arrangeOkey,classicDiscardOptions,okeyOpeningPlan} from './okey-sort.js';
import {hoNew,hoGameAction,hoLegal,hoMeld,hoRank,hoAnalysis} from './hoskin.js';
export function fail(message,status=400){throw Object.assign(new Error(message),{status})}
export function check(value,message){if(!value)fail(message)}
export function shuffle(items){let a=[...items];for(let i=a.length-1;i>0;i--){const n=new Uint32Array(1); crypto.getRandomValues(n); const j=n[0]%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
export const suits=['♠','♥','♦','♣'];
export function cardSuit(c){return Math.floor(c/13)}
export function cardRank(c){return c%13+2}
export const tile=okeyTile;
export {validateMeld};
export function legalCards(g,p){
 const h=g.hands[p],s=g.trick.length?cardSuit(g.trick[0].card):null;
 if(s===null)return h;
 // Follow the led suit, and beat the highest card of that suit whenever possible.
 // When void, trump is mandatory; if a trump has been played, overtrump if possible.
 const same=h.filter(c=>cardSuit(c)===s);
 const trump=h.filter(c=>cardSuit(c)===g.trump);
 const required=same.length?same:trump;
 if(!required.length)return h;
 const suit=cardSuit(required[0]);
 const highest=Math.max(-1,...g.trick.filter(x=>cardSuit(x.card)===suit).map(x=>cardRank(x.card)));
 const higher=required.filter(c=>cardRank(c)>highest);
 return higher.length?higher:required;
}
// An automatic turn is safe only when the player has exactly one legal card.
export function forcedBatakCard(g,p){
 if(g?.type!=='batak'||g.phase!=='play'||g.turn!==p)return null;
 const legal=legalCards(g,p);return legal.length===1?legal[0]:null;
}
export function newGame(type,round=1,rules={}){
 if(type==='tavla')return bgNew(round);
 if(type==='hoskin')return hoNew(round,rules);
 if(type==='batak'){let d=shuffle(Array.from({length:52},(_,i)=>i));return {type,round,phase:'bid',turn:(round-1)%4,bids:[null,null,null,null],passed:[false,false,false,false],bid:0,bidder:null,trump:null,trick:[],lastTrick:[],won:[0,0,0,0],hands:Array.from({length:4},(_,i)=>d.slice(13*i,13*i+13).sort((a,b)=>a-b)),actions:0,notice:'İhale başladı.'}}
 let d=shuffle(Array.from({length:106},(_,i)=>i)),idx=d.findIndex(c=>c<104),ind=d.splice(idx,1)[0],turn=(round-1)%4,hands=Array.from({length:4},()=>d.splice(0,type==='classic'?14:21).sort((a,b)=>a-b));hands[turn].push(d.shift());
 return {type,round,phase:'play',turn,step:'discard',indicatorRank:ind%13+1,indicatorColor:Math.floor(ind/13)%4,indicator:ind,rules:{teams:rules.teams===true,indicator:rules.indicator===true,colored:rules.colored===true,escalating:type==='okey'&&rules.escalating===true},indicatorHolder:type==='classic'&&rules.indicator===true?hands.findIndex(h=>h.some(c=>c<104&&c%13===ind%13&&Math.floor(c/13)%4===Math.floor(ind/13)%4)):-1,hands,stock:d,discard:[[],[],[],[]],lastDiscard:[null,null,null,null],melds:[],opened:[null,null,null,null],openingValues:[null,null,null,null],discardPenalties:[0,0,0,0],taken:null,actions:0,notice:type==='classic'?'OKEY başladı.':'101 Okey başladı.'}
}
export function gameAction(g,p,a){
 if(g?.type==='tavla')return bgAction(g,p,a);
 if(g?.type==='hoskin')return hoGameAction(g,p,a);
 check(g&&g.phase!=='done','Aktif bir el yok.');check(g.turn===p,'Sıra sende değil.');let h=g.hands[p];
 if(Array.isArray(g.discard)&&!Array.isArray(g.lastDiscard))g.lastDiscard=g.discard.map(pile=>pile.at(-1)??null);
 if(g.type==='batak'){
  if(g.phase==='bid'){
   const temporary=a.kind==='bid-pass',b=temporary?0:Number(a.value);
   check((temporary||a.kind==='bid')&&Number.isInteger(b)&&(b===0||(b>=5&&b<=13&&b>g.bid)),'Geçersiz ihale.');
   if(!Array.isArray(g.passed))g.passed=g.bids.map(x=>x===0);
   check(!g.passed[p],'TAMAM diyen oyuncu yeniden ihaleye giremez.');
   g.bidStatus??=g.bids.map((v,i)=>g.passed[i]?'done':v>0?'raise':null);
   if(temporary)g.bidStatus[p]='pass';
   else if(!b){g.passed[p]=true;g.bidStatus[p]='done'}
   else{g.bids[p]=b;g.bid=b;g.bidder=p;g.bidStatus[p]='raise'}
   if(g.passed.every(Boolean)){
    if(!g.bid){g.bid=5;g.bidder=p;g.bids[p]=5}
    g.auctionConfirmed=true;g.turn=g.bidder;g.phase='trump';g.notice='İhaleyi alan koz seçecek.';
   }else{
    for(let k=1;k<=4;k++){const c=(p+k)%4;if(!g.passed[c]){g.turn=c;break}}
    g.notice=b?'Teklif: '+b:temporary?'PAS · sonraki turda tekrar teklif verebilir.':'TAMAM · ihaleden çekildi.';
   }
  }else if(g.phase==='bid-confirm'){
   check(a.kind==='confirm-bid'&&p===g.bidder,'İhale sahibi TAMAM demeli.');g.auctionConfirmed=true;g.phase='trump';g.notice='İhaleyi alan koz seçecek.';
  }else if(g.phase==='trump'){
   check(a.kind==='trump'&&Number.isInteger(a.value)&&a.value>=0&&a.value<4,'Koz seç.');g.trump=a.value;g.phase='play';g.notice='Koz '+suits[g.trump]+'. İlk kartı oyna.'
  }else{
   check(a.kind==='play'&&legalCards(g,p).includes(a.card),'Açılan renge uy; mümkünse yükselt. O renk yoksa koz oyna ve mümkünse kozu yükselt.');h.splice(h.indexOf(a.card),1);g.trick.push({seat:p,card:a.card});
   if(g.trick.length===4){let led=cardSuit(g.trick[0].card), power=c=>(cardSuit(c)===g.trump?100:cardSuit(c)===led?50:0)+cardRank(c);let winner=g.trick.reduce((x,y)=>power(y.card)>power(x.card)?y:x).seat;
    g.won[winner]++;g.lastTrick=g.trick;g.lastTrickWinner=winner;g.trick=[];g.turn=winner;g.notice=(winner+1)+'. koltuk eli aldı.';
    if(g.hands.every(x=>!x.length)){g.phase='done';g.delta=g.won.map((n,i)=>i===g.bidder?(n>=g.bid?n:-g.bid):n);g.notice='El bitti.'}
   }else g.turn=(p+1)%4;
  }
 }else if(g.type==='classic'){
  if(a.kind==='draw'){
   check(g.step==='draw','Önce taş at.');let c;
   if(a.source==='discard'){const prev=(p+3)%4;check(g.discard[prev].length,'Alınacak taş yok.');c=g.discard[prev].pop();g.taken=c}
   else {if(!g.stock.length){g.phase='done';g.winner=null;g.delta=[0,0,0,0];g.notice='Taşlar bitti, el berabere.';g.actions++;return}c=g.stock.shift();g.taken=null}
   h.push(c);g.step='discard';g.notice='Taş çekildi.';
  }else if(a.kind==='return'){
   check(g.step==='discard'&&g.taken!==null&&h.includes(g.taken),'Geri verilecek taş yok.');h.splice(h.indexOf(g.taken),1);g.discard[(p+3)%4].push(g.taken);g.taken=null;g.step='draw';g.notice='Taş geri verildi.';
  }else if(a.kind==='discard'||a.kind==='finish'){
   check(g.step==='discard'&&h.length===15&&h.includes(a.card),'Atılacak taşı seç.');const rest=h.filter(c=>c!==a.card),win=classicWinning(rest,g);
   if(a.kind==='finish')check(win,'El henüz bitmeye hazır değil.');
   h.splice(h.indexOf(a.card),1);recordDiscard(g,p,a.card);g.taken=null;
   if(win){g.phase='done';g.winner=p;g.finishMode=win;g.winningHand=[...h];const colors=new Set(h.filter(c=>!tile(c,g).wild).map(c=>tile(c,g).color));const color=colors.size===1?[...colors][0]:null;g.finishColor=color;const base=g.rules?.colored&&color!==null?([4,2,4,2][color]):2;const points=base*(win==='pairs'?2:1)*(tile(a.card,g).wild?2:1);g.delta=g.rules?.colored?g.hands.map((_,i)=>i===p||g.rules.teams&&i%2===p%2?points:-points):g.hands.map((_,i)=>i===p||g.rules?.teams&&i%2===p%2?points:0);g.notice=win==='pairs'?'Çifte bitiş!':'Okey! El bitti.'}
   else {g.turn=(p+1)%4;g.step='draw';g.notice='Sıra sonraki oyuncuda.'}
  }else fail('OKEY’de el açılmaz; taşları diz ve bitir.');
 }else{
  if(a.kind==='draw'){check(g.step==='draw','Önce taş at.');let c;if(a.source==='discard'){let prev=(p+3)%4;check(g.discard[prev].length,'Alınacak taş yok.');c=g.discard[prev].pop();g.taken=c}else{if(!g.stock.length){endOkey(g,null);return}c=g.stock.shift();g.taken=null}h.push(c);g.step='discard';g.notice='Taş çekildi.'}
  else if(a.kind==='open'){
   check(g.step==='discard'&&!g.opened[p],'Önce taş çek; el zaten açılmış olabilir.');const groups=a.groups, pair=a.mode==='pairs';check(Array.isArray(groups)&&groups.length>0&&groups.length<=(pair?10:7),'Grupları seç.');let flat=groups.flat();check(flat.length<h.length&&new Set(flat).size===flat.length&&flat.every(c=>h.includes(c)),'Geçersiz taş seçimi.');let vals=groups.map(x=>validateMeld(x,g,pair));check(vals.every(x=>x!==null),'Gruplardan biri geçersiz.');
   const value=vals.reduce((x,y)=>x+y,0),minimum=okeyOpeningMinimum(g,p);check(pair?groups.length>=5:value>=minimum,pair?'En az beş çift gerekli.':'Seri toplamı en az '+minimum+' olmalı.');
   if(g.taken!==null)check(flat.includes(g.taken),'Yerden alınan taşı açarken kullanmalısın.');
   flat.forEach(c=>h.splice(h.indexOf(c),1));groups.forEach(cards=>{const layout=placedOkeyMeld(cards,g,pair);g.melds.push({seat:p,cards:layout.slots.map(x=>x.card),pair,layout})});g.opened[p]=pair?'pairs':'sets';if(!g.openingValues)g.openingValues=[null,null,null,null];g.openingValues[p]=pair?null:value;g.taken=null;g.notice=pair?'Çift açıldı.':value+' puanla el açıldı.'
  }else if(a.kind==='meld'){
   check(g.step==='discard'&&g.opened[p],'Önce el aç.');let cards=a.cards;check(Array.isArray(cards)&&cards.length<h.length&&new Set(cards).size===cards.length&&cards.every(c=>h.includes(c)),'Geçersiz taşlar.');let pair=g.opened[p]==='pairs';check(validateMeld(cards,g,pair)!==null,'Geçersiz grup.');cards.forEach(c=>h.splice(h.indexOf(c),1));const layout=placedOkeyMeld(cards,g,pair);g.melds.push({seat:p,cards:layout.slots.map(x=>x.card),pair,layout});if(cards.includes(g.taken))g.taken=null;g.notice='Grup masaya işlendi.'
  }else if(a.kind==='extend'){
   check(g.step==='discard'&&g.opened[p],'Önce el aç.');let m=g.melds[a.index],c=a.card;check(m&&!m.pair&&h.includes(c)&&h.length>1,'Geçersiz ekleme.');const extension=okeyMeldExtension(m,c,g);check(extension,'Bu taş gruba uymaz.');h.splice(h.indexOf(c),1);m.layout=extension;m.cards=extension.slots.map(x=>x.card);if(g.taken===c)g.taken=null;g.notice='Taş işlendi.'
  }else if(a.kind==='discard'){
   check(g.step==='discard'&&h.includes(a.card),'Atılacak taşı seç.');check(g.taken===null,'Yerden alınan taşı açmalı veya masaya işlemelisin.');const penalty=okeyIsWorkable(a.card,g);if(!g.discardPenalties)g.discardPenalties=[0,0,0,0];if(penalty)g.discardPenalties[p]+=101;h.splice(h.indexOf(a.card),1);recordDiscard(g,p,a.card);if(!h.length){endOkey(g,p);if(penalty)g.notice+=' İşler taş: 101 ceza.'}else{g.turn=(p+1)%4;g.step='draw';g.notice=penalty?'İşler taş atıldı: 101 ceza puanı.':'Sıra sonraki oyuncuda.'}
  }else if(a.kind==='return'){check(g.taken!==null&&h.includes(g.taken),'Geri verilecek taş yok.');h.splice(h.indexOf(g.taken),1);g.discard[(p+3)%4].push(g.taken);g.taken=null;g.step='draw';g.notice='Taş geri verildi.'}
  else fail('Geçersiz hamle.');
 }
 g.actions++;
}
// Keep the public last throw even if the next player takes it. Older rooms migrate lazily.
function recordDiscard(g,p,c){
 if(!Array.isArray(g.lastDiscard))g.lastDiscard=g.discard.map(pile=>pile.at(-1)??null);
 g.discard[p].push(c);g.lastDiscard[p]=c;
}
function endOkey(g,winner){g.phase='done';g.winner=winner;g.delta=g.hands.map((h,i)=>(i===winner?-101:g.opened[i]?h.reduce((n,c)=>n+(tile(c,g).wild?101:tile(c,g).rank),0):202)+(g.discardPenalties?.[i]||0));g.notice=winner===null?'Taşlar bitti.':'El bitti.'}
export function publicGame(g,seat){if(!g)return null;if(g.type==='tavla')return bgPublic(g,seat);const {hands,stock,taken,burial,originalBurial,scoreEntries,...rest}=g;if(g.type==='okey'){rest.openingValues=g.openingValues??[null,null,null,null];rest.discardPenalties=g.discardPenalties??[0,0,0,0];}if(g.type==='hoskin'&&burial){rest.burialCount=burial.length;if(g.phase==='done')rest.burial=[...burial];}if(g.type==='hoskin'&&g.phase==='bury-select'&&seat===g.bidder){rest.exchangeCards=[...(originalBurial??hands[seat].slice(-5))];}if(g.type==='hoskin'&&g.phase==='prebid'&&seat>=0&&seat<hands.length){rest.analysis=hoAnalysis(hands[seat]);}if(g.type==='hoskin'&&['prebid','bid','bid-confirm','start-confirm','meld','ready','trump','bury-select','bury-take'].includes(g.phase)){rest.meldDetails=g.meldDetails.map((d,i)=>g.declared[i]||i===seat?d:[]);rest.meldPoints=g.meldPoints.map((n,i)=>g.declared[i]||i===seat?n:null)}return {...rest,hand:seat>=0?hands[seat]:[],counts:hands.map(h=>h.length),stockCount:stock?.length,fromDiscard:seat===g.turn&&taken!==null&&taken!==undefined,takenTile:seat===g.turn&&taken!==null&&taken!==undefined?taken:null,legal:g.phase==='play'&&g.turn===seat?(g.type==='batak'?legalCards(g,seat):g.type==='hoskin'?hoLegal(g,seat):[]):[]}}

// Robots act with their own cards and the public table state only.
export function botAction(g,p){
 if(g.type==='tavla')return bgBot(g);
 const h=g.hands[p];
 if(g.phase==='prebid')return {kind:'calc-ready'};
 if(g.phase==='bid'){
  const skip=()=>g.bidStatus?.[p]==='pass'||g.passed.filter(x=>!x).length===1?{kind:'bid',value:0}:{kind:'bid-pass'};
  if(g.bidder===p)return skip();
  if(g.type==='batak'){const counts=suits.map((_,i)=>h.filter(c=>cardSuit(c)===i).length);const preferred=counts.indexOf(Math.max(...counts));const honors=h.filter(c=>cardSuit(c)===preferred&&cardRank(c)>=11).length;const outsideAces=h.filter(c=>cardSuit(c)!==preferred&&cardRank(c)===14).length;const outsideKings=h.filter(c=>cardSuit(c)!==preferred&&cardRank(c)===13).length;const strength=Math.floor(counts[preferred]*.72+honors*.55+outsideAces*.9+outsideKings*.3);let bid=Math.max(5,g.bid+1);return strength>=bid&&bid<=13?{kind:'bid',value:bid}:skip();}
  if(g.bidder===null)return {kind:'bid',value:g.rules.minBid};
  // Robot bids only on its own melds and high cards; never sees the hidden burial.
  const next=g.bid+g.rules.step,bestMeld=Math.max(...[0,1,2,3].map(s=>hoMeld(h,s).points));
  const high=h.filter(c=>hoRank(c)===4).length,ceiling=Math.min(1400,bestMeld+400+high*40+Math.max(...[0,1,2,3].map(s=>h.filter(c=>Math.floor(c/5)%4===s).length))*12);
  return next<=ceiling?{kind:'bid',value:next}:skip();
 }
 if(g.phase==='bid-confirm')return {kind:'confirm-bid'};
 if(g.phase==='start-confirm')return {kind:'begin'};
 if(g.phase==='bury-take')return {kind:'bury-take'};
 if(g.phase==='bury-select'){
  const cards=[...h].sort((a,b)=>[1,2,3,0,4][a%5]-[1,2,3,0,4][b%5]).slice(0,5),kept=h.filter(c=>!cards.includes(c));
  const strengths=[0,1,2,3].map(s=>hoMeld(kept,s).points+kept.filter(c=>Math.floor(c/5)%4===s).length*7);
  return {kind:'bury',cards,trump:strengths.indexOf(Math.max(...strengths))};
 }
 if(g.phase==='ready')return {kind:'begin'};
 if(g.phase==='trump'){let counts=[0,0,0,0];for(const c of h)counts[g.type==='hoskin'?Math.floor(c/5)%4:cardSuit(c)]++;return {kind:'trump',value:counts.indexOf(Math.max(...counts))};}
 if(g.phase==='meld')return {kind:'declare'};
 if(g.type==='batak'||g.type==='hoskin'){let legal=g.type==='batak'?legalCards(g,p):hoLegal(g,p);return {kind:'play',card:legal[0]};}
 if(g.step==='draw')return {kind:'draw',source:'stock'};
 if(g.type==='classic'){const wins=classicDiscardOptions(h,g);if(wins.size)return {kind:'finish',card:wins.keys().next().value};const plan=arrangeOkey(h,g,'sets');return {kind:'discard',card:plan.leftovers.find(c=>!tile(c,g).wild)??plan.leftovers[0]??h.find(c=>!tile(c,g).wild)??h[0]};}
 if(g.taken!==null)return {kind:'return'};
 const candidates=[];for(let i=0;i<h.length;i++)for(let j=i+1;j<h.length;j++)for(let k=j+1;k<h.length;k++){let cards=[h[i],h[j],h[k]],v=validateMeld(cards,g);if(v!==null)candidates.push({cards,v});}
 candidates.sort((a,b)=>b.v-a.v);let used=new Set(),groups=[],total=0;
 for(const {cards,v} of candidates){if(cards.some(c=>used.has(c))||used.size+cards.length>=h.length||groups.length===7)continue;cards.forEach(c=>used.add(c));groups.push(cards);total+=v;}
 if(!g.opened[p]&&total>=okeyOpeningMinimum(g,p))return {kind:'open',mode:'sets',groups};
 if(!g.opened[p]||g.opened[p]==='pairs'){
  const pairs=okeyOpeningPlan(arrangeOkey(h,g,'pairs'),g,h,'pairs');
  if(!g.opened[p]&&pairs.canOpen)return {kind:'open',mode:'pairs',groups:pairs.groups};
  if(g.opened[p]==='pairs'&&pairs.groups.length&&h.length>2)return {kind:'meld',cards:pairs.groups[0]};
 }
 if(g.opened[p]==='sets'&&groups.length)return {kind:'meld',cards:groups[0]};
 if(g.opened[p]&&h.length>1){for(let i=0;i<g.melds.length;i++)for(const c of h)if(okeyMeldExtension(g.melds[i],c,g)!==null)return {kind:'extend',index:i,card:c};}
 return {kind:'discard',card:h.find(c=>!used.has(c)&&!tile(c,g).wild&&!okeyIsWorkable(c,g))??h.find(c=>!tile(c,g).wild&&!okeyIsWorkable(c,g))??h.find(c=>!okeyIsWorkable(c,g))??h[0]};
}
