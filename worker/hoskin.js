function hoCheck(v,msg){if(!v)throw Object.assign(new Error(msg),{status:400})}
export const hoRanks=['J','Q','K','10','A'], hoPoints=[2,3,4,10,11];
export function hoSuit(c){return Math.floor(c/5)%4}
export function hoRank(c){return c%5}
export function hoOptions(raw={}){
 let min=Number(raw.minBid),step=Number(raw.step),target=Number(raw.target);
 const mode=['solo','teams'].includes(raw.mode)?raw.mode:'three';
 return {mode,players:mode==='three'?3:4,teams:mode==='teams',minBid:550,step:10,target:[3550,4550,5550].includes(target)?target:4550,follow:'raise',noTrick:raw.noTrick!==false};
}
export function hoMeld(hand,trump,visual=false){
 const counts=Array(20).fill(0);hand.forEach(c=>counts[hoSuit(c)*5+hoRank(c)]++);
 const min=arr=>Math.min(...arr.map(i=>counts[i]));
 let points=0,details=[];
 const categories=[['Aslar',4,[0,100,1000,1500,2000]],['Papazlar',2,[0,80,800,1200,1600]],['Kızlar',1,[0,60,600,900,1200]],['Valeler',0,[0,40,400,600,800]]];
 for(const [name,r,table] of categories){let n=min([r,5+r,10+r,15+r]);if(n){points+=table[n];details.push({name,count:n,points:table[n],...(visual?{ids:[r,5+r,10+r,15+r]}:{})})}}
 let n=min([1,10]);if(n){const p=[0,40,300,600,3600][n];points+=p;details.push({name:'Pinik',count:n,points:p,...(visual?{ids:[1,10]}:{})})}
 const marriages=[0,1,2,3].map(s=>[s*5+1,s*5+2]),run=[0,1,2,3,4].map(r=>trump*5+r);
 const pairSets=marriages.flat(),kel=[0,1,2,3].flatMap(s=>[s*5,s*5+1,s*5+2]),tam=[...run,...marriages.filter((_,s)=>s!==trump).flat()];
 const choices=[{name:'Çift takım',ids:pairSets,qty:2,points:2400},{name:'Kelli takım',ids:kel,qty:1,points:320},{name:'Tam takım',ids:tam,qty:1,points:350},{name:'Takım',ids:pairSets,qty:1,points:240},{name:'Koz serisi',ids:run,qty:1,points:150},...marriages.map((ids,s)=>({name:s===trump?'Koz evlisi':'Evli',ids,qty:1,points:s===trump?40:20}))];
 let best={points:0,details:[]};function choose(i,c,total,d){
  if(i===choices.length){if(total>best.points)best={points:total,details:d};return}
  let x=choices[i],max=Math.min(...x.ids.map(j=>Math.floor(c[j]/x.qty)));for(let k=0;k<=max;k++){let a=[...c];for(const j of x.ids)a[j]-=k*x.qty;choose(i+1,a,total+k*x.points,k?[...d,{name:x.name,count:k,points:k*x.points,...(visual?{ids:x.ids,qty:x.qty}:{})}]:d)}
 }
 choose(0,counts,0,[]);return {points:points+best.points,details:[...details,...best.details]};
}
// Only the requesting seat's own cards are evaluated for the pre-auction display.
export function hoAnalysis(hand){
 const plans=[0,1,2,3].map(trump=>{
  const m=hoMeld(hand,trump,true);
  const groups=m.details.map(d=>({...d,cards:d.ids.flatMap(id=>hand.filter(c=>c%20===id).slice(0,d.count*(d.qty||1)))}));
  return {trump,points:m.points,groups,strength:hand.filter(c=>hoSuit(c)===trump).length};
 });
 const recommended=[...plans].sort((a,b)=>b.points-a.points||b.strength-a.strength||a.trump-b.trump)[0].trump;
 return {plans,recommended};
}
export function hoRanking(scores,target,teams=false){
 const order=(teams?[{score:scores[0],seat:0,partner:2},{score:scores[1],seat:1,partner:3}]:scores.map((score,seat)=>({score,seat}))).sort((a,b)=>b.score-a.score||a.seat-b.seat);
 return order[0]?.score>=target?order.map((x,i)=>({...x,rank:i+1})) : null;
}
export function hoNew(round,raw={}){
 let rules=hoOptions(raw),deck=Array.from({length:80},(_,i)=>i);for(let i=79;i>0;i--){const a=new Uint32Array(1);crypto.getRandomValues(a);let j=a[0]%(i+1);[deck[i],deck[j]]=[deck[j],deck[i]]}
 const n=rules.players,size=n===3?25:20,arr=v=>Array(n).fill(v);let turn=(round-1)%n;return {type:'hoskin',round,rules,phase:'prebid',calcReady:arr(false),turn,first:turn,bids:arr(null),passed:arr(false),bid:0,bidder:null,auctionConfirmed:false,startReady:arr(false),trump:null,trick:[],lastTrick:[],won:arr(0),cardPoints:arr(0),meldPoints:arr(0),meldDetails:Array.from({length:n},()=>[]),declared:arr(false),hands:Array.from({length:n},(_,i)=>deck.slice(i*size,(i+1)*size).sort((a,b)=>hoSuit(a)-hoSuit(b)||hoPower(b)-hoPower(a))),burial:deck.slice(n*size),actions:0,notice:'HESAPLA: İhaleden önce herkes elini incelesin ve HAZIR desin.'}
}
export function hoPower(c){return [1,2,3,0,4][hoRank(c)]}
export function hoLegal(g,p){
 const h=g.hands[p];if(!g.trick.length||g.rules.follow==='free')return h;
 const led=hoSuit(g.trick[0].card),same=h.filter(c=>hoSuit(c)===led);let legal=same.length?same:h.filter(c=>hoSuit(c)===g.trump);if(!legal.length)return h;
 if(g.rules.follow==='raise'&&led===g.trump){let played=g.trick.filter(x=>hoSuit(x.card)===g.trump),power=hoPower;if(played.length){let highest=Math.max(...played.map(x=>power(x.card))),bigger=legal.filter(c=>power(c)>highest);if(bigger.length)return bigger}}
 return legal
}
// Keep the first equal-strength card: no later copy can replace it.
export function hoTrickWinner(trick,trump){
 if(!trick?.length)return null;
 const led=hoSuit(trick[0].card);
 const category=c=>hoSuit(c)===trump?2:hoSuit(c)===led?1:0;
 let winner=trick[0];
 for(const x of trick.slice(1)){
  const a=category(x.card),b=category(winner.card);
  if(a>b||(a===b&&a>0&&hoPower(x.card)>hoPower(winner.card)))winner=x;
 }
 return winner.seat;
}
function hoSetTrump(g,trump){
 g.trump=trump;g.phase=g.hands.length===3?'play':'meld';g.turn=g.bidder;g.notice=g.hands.length===3?'İhale sahibi ilk kâğıdını atarak oyunu başlatır.':'Beyan puanları hesaplandı. Oyuncular sırayla onaylayacak.';
 if(g.hands.length===3)g.declared=g.declared.map(()=>true);
 g.hands.forEach((h,i)=>{let m=hoMeld(h,g.trump);g.meldPoints[i]=m.points;g.meldDetails[i]=m.details});
}
export function hoGameAction(g,p,a){
 hoCheck(Number.isInteger(p)&&p>=0&&p<g.hands.length&&g.phase!=='done','Geçersiz oyuncu.');
 const n=g.hands.length,three=n===3;
 if(g.phase==='prebid'){
  hoCheck(a.kind==='calc-ready'&&!g.calcReady[p],'İhale bitmeden önce hesapla ve HAZIR de.');
  g.calcReady[p]=true;
  if(g.calcReady.every(Boolean)){g.phase='bid';g.turn=g.first;g.notice='Herkes hazır. İhale '+g.rules.minBid+' ile başlar.';}
  else {if(g.calcReady[g.turn])g.turn=g.calcReady.findIndex(v=>!v);g.notice='Hazır: '+g.calcReady.filter(Boolean).length+'/'+n;}
  g.actions++;return;
 }
 // Readiness is independent: every seated player may press BAŞLA without waiting for their turn.
 if(g.phase==='start-confirm'){
  hoCheck(a.kind==='begin'&&!g.startReady[p],'Yalnızca bir kez BAŞLA onayı verilebilir.');
  g.startReady[p]=true;
  if(g.startReady.every(Boolean)){g.phase=three?'bury-take':'trump';g.turn=g.bidder;g.notice=three?'Herkes hazır. Gömü yalnız ihale sahibine açıldı.':'Herkes hazır. İhale sahibi koz seçecek.';}
  else {if(g.startReady[g.turn])g.turn=g.startReady.findIndex(v=>!v);g.notice='Başla onayı bekleniyor: '+g.startReady.filter(Boolean).length+'/'+n;}
  g.actions++;return;
 }
 hoCheck(g.turn===p,'Sıra sende değil.');
 if(g.phase==='bid'){
  hoCheck(['bid','bid-pass'].includes(a.kind),'İhale bitmeden gömü alınamaz.');
  const temporary=a.kind==='bid-pass',b=temporary?0:Number(a.value);
  hoCheck(!g.passed[p],'TAMAM diyen oyuncu tekrar teklif veremez.');
  hoCheck((temporary||a.kind==='bid')&&Number.isInteger(b)&&(b===0||(b>=Math.max(g.rules.minBid,g.bid+g.rules.step)&&b<=9990&&(b-g.rules.minBid)%g.rules.step===0)),'Geçersiz ihale teklifi.');
  if(g.bidder===null)hoCheck(b>=g.rules.minBid,'İlk teklif en az '+g.rules.minBid+' olmalı.');
  g.bidStatus??=g.bids.map((v,i)=>g.passed[i]?'done':v>0?'raise':null);
  if(temporary)g.bidStatus[p]='pass';
  else if(!b){g.passed[p]=true;g.bidStatus[p]='done'}
  else{g.bids[p]=b;g.bid=b;g.bidder=p;g.bidStatus[p]='raise'}
  if(g.passed.every(Boolean)){
   g.auctionConfirmed=true;g.startReady=Array(n).fill(false);g.phase='start-confirm';g.turn=g.bidder;
   g.notice='İhale '+g.bid+' ile kesinleşti. Her oyuncu BAŞLA düğmesine basmalı.';
  }else{
   for(let k=1;k<=n;k++){const c=(p+k)%n;if(!g.passed[c]){g.turn=c;break}}
   g.notice=b?'Yeni ihale: '+b:temporary?'PAS · sonraki turda tekrar teklif verebilir.':'TAMAM · ihaleden çekildi.';
  }
 }else if(g.phase==='bid-confirm'){
  hoCheck(p===g.bidder&&a.kind==='confirm-bid','Yalnızca en yüksek teklif sahibi TAMAM diyebilir.');
  g.auctionConfirmed=true;g.startReady=Array(n).fill(false);g.phase='start-confirm';g.turn=g.bidder;g.notice='İhale '+g.bid+' ile kesinleşti. Her oyuncu BAŞLA düğmesine basmalı.';
 }else if(g.phase==='bury-take'){
  // Previous-version active hands can finish; new hands must have every approval.
  hoCheck(g.auctionConfirmed===undefined||(g.auctionConfirmed&&g.startReady?.every(Boolean)),'İhale ve BAŞLA onayları tamamlanmadı.');
  hoCheck(a.kind==='bury-take'&&p===g.bidder&&g.burial.length===5,'Gömüyü yalnız ihale sahibi alabilir.');g.originalBurial=[...g.burial];g.hands[p].push(...g.burial);g.hands[p].sort((a,b)=>hoSuit(a)-hoSuit(b)||hoPower(b)-hoPower(a));g.burial=[];g.phase='bury-select';g.notice='30 kâğıt renk gruplarına yerleşti. Yeniden hesapla, 5 kâğıdı göm ve HAZIRIM de.';
 }else if(g.phase==='bury-select'){
  const h=g.hands[p],cards=a.cards;hoCheck(a.kind==='bury'&&p===g.bidder&&h.length===30&&Array.isArray(cards)&&cards.length===5&&new Set(cards).size===5&&cards.every(c=>h.includes(c)),'Tam 5 kâğıt seç.');if(a.trump!==undefined)hoCheck(Number.isInteger(a.trump)&&a.trump>=0&&a.trump<4,'Gömüyü kapatmadan koz seç.');
  g.burial=[...cards];g.hands[p]=h.filter(c=>!cards.includes(c)).sort((a,b)=>hoSuit(a)-hoSuit(b)||hoPower(b)-hoPower(a));delete g.originalBurial;
  if(a.trump!==undefined)hoSetTrump(g,a.trump);else{g.phase='trump';g.notice='Kozunu seç.';}
 }else if(g.phase==='trump'){
  hoCheck(a.kind==='trump'&&Number.isInteger(a.value)&&a.value>=0&&a.value<4,'Koz seç.');
  hoSetTrump(g,a.value);
 }else if(g.phase==='ready'){
  hoCheck(a.kind==='begin','Başla düğmesine bas.');g.declared=g.declared.map(()=>true);g.phase='play';g.notice='İlk kâğıdı ihale sahibi oynar.';
 }else if(g.phase==='meld'){
  hoCheck(a.kind==='declare','Beyan puanını onayla.');g.declared[p]=true;
  if(g.declared.every(Boolean)){g.phase='play';g.turn=g.bidder;g.notice='İlk kartı ihaleyi alan oynar.'}else g.turn=(p+1)%n
 }else if(g.phase==='play'){
  hoCheck(a.kind==='play'&&hoLegal(g,p).includes(a.card),'Masa kuralına uygun kart seç.');let h=g.hands[p];h.splice(h.indexOf(a.card),1);g.trick.push({seat:p,card:a.card});
  if(g.trick.length===n){const winner=hoTrickWinner(g.trick,g.trump);
   g.won[winner]++;g.lastTrickPoints=g.trick.reduce((s,x)=>s+hoPoints[hoRank(x.card)],0);g.cardPoints[winner]+=g.lastTrickPoints;g.lastTrick=g.trick;g.lastTrickWinner=winner;g.trick=[];g.turn=winner;g.notice=(winner+1)+'. koltuk eli aldı.';
   if(g.hands.every(h=>h.length===0)){g.cardPoints[winner]+=20;g.lastTrickPoints+=20;g.phase='done';hoFinalize(g)}
  }else g.turn=(p+1)%n
 }
 g.actions++;
}
export function hoFinalize(g){
 const earned=g.meldPoints.map((n,i)=>(g.rules.noTrick&&!g.won[i]?0:n)+g.cardPoints[i]);
 if(g.rules.teams){const team=[earned[0]+earned[2],earned[1]+earned[3]],b=g.bidder%2;if(team[b]<g.bid)team[b]=-g.bid;g.delta=[team[0],team[1],team[0],team[1]]}
 else g.delta=earned.map((n,i)=>i===g.bidder&&n<g.bid?-g.bid:n);
 g.notice='El bitti. Beyan ve kart puanları hesaplandı.';
}
