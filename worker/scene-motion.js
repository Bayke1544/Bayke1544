// Motion is derived only from accepted public state; never predicts a move or exposes a hidden piece.
export function sceneEvents(previous,next){
 const a=previous?.game,b=next?.game;
 if(!a||!b||previous.id!==next.id||a.round!==b.round||a.startedAt!==b.startedAt)return [];
 return (b.soundEvents||[]).filter(e=>e.seq>(a.soundSeq||0));
}
export function changedCheckerPoints(before,after,seat){
 const sign=seat===0?1:-1;
 const count=n=>Math.max(0,n*sign);
 const from=[],to=[];
 for(let i=0;i<24;i++){
  const difference=count(after.board[i])-count(before.board[i]);
  if(difference<0)from.push(i);if(difference>0)to.push(i);
 }
 if((after.off?.[seat]||0)>(before.off?.[seat]||0))to.push(24);
 if((after.bar?.[seat]||0)<(before.bar?.[seat]||0))from.push(-1);
 return {from,to};
}
let scenePrevious=null,sceneAnimations=new Set();
function sceneVisible(selector){return Array.from(document.querySelectorAll(selector)).find(el=>!!(el.getBoundingClientRect().width&&el.getBoundingClientRect().height))}
function sceneSeat(index){return sceneVisible('[data-scene-seat="'+index+'"]')}
function sceneReduced(){return window.matchMedia('(prefers-reduced-motion: reduce)').matches||document.hidden}
function sceneFly(el,source,duration=330){
 if(!el||!source||sceneReduced()||!el.animate)return;
 const b=el.getBoundingClientRect(),a=source.getBoundingClientRect();
 if(!b.width||!b.height||!a.width||!a.height)return;
 const dx=a.left+a.width/2-b.left-b.width/2,dy=a.top+a.height/2-b.top-b.height/2;
 if(Math.abs(dx)+Math.abs(dy)<6)return;
 const ghost=el.cloneNode(true);
 ghost.removeAttribute('id');ghost.removeAttribute('data-select');ghost.setAttribute('aria-hidden','true');ghost.tabIndex=-1;
 ghost.classList.add('scene-flying');
 Object.assign(ghost.style,{left:b.left+'px',top:b.top+'px',width:b.width+'px',height:b.height+'px',margin:'0',minWidth:'0',minHeight:'0',maxWidth:'none',maxHeight:'none'});
 document.body.append(ghost);sceneAnimations.add(ghost);
 const motion=ghost.animate([{transform:'translate('+dx+'px,'+dy+'px) scale(.95) rotate(-7deg)',filter:'brightness(1.1)'},{transform:'translate(0,0) scale(1.03) rotate(1deg)',offset:.86},{transform:'translate(0,0) scale(1)'}],{duration,easing:'cubic-bezier(.18,.7,.2,1)'});
 el.animate([{opacity:0},{opacity:0,offset:.82},{opacity:1}],{duration,easing:'linear'});
 const done=()=>{ghost.remove();sceneAnimations.delete(ghost)};motion.onfinish=done;motion.oncancel=done;setTimeout(done,duration+120);
}
function sceneRollDice(){
 const board=sceneVisible('.tavla-board');if(!board||sceneReduced())return;
 const bounds=board.getBoundingClientRect();
 board.querySelectorAll('.tavla-die').forEach((el,i)=>{
  const box=el.getBoundingClientRect(),value=Number(el.dataset.dieValue),sign=i===0?1:-1;
  // Travel within the wooden board, bounce twice, roll the faces and settle on the server's genuine result.
  const dx=(bounds.width*.23)*sign,dy=Math.min(bounds.height*.22,54);
  const angle=Number(el.dataset.dieAngle)||0;
  const transform=(x,y,r,rx=0)=>'translate(-50%,-50%) translate('+x+'px,'+y+'px) rotate('+r+'deg) rotateX('+rx+'deg)';
  const frames=[{transform:transform(dx,-dy,-320*sign,54),offset:0},{transform:transform(dx*.45,dy*.45,-178*sign,-48),offset:.3},{transform:transform(-dx*.13,-dy*.24,-72*sign,35),offset:.58},{transform:transform(dx*.05,dy*.09,angle+22*sign,-12),offset:.81},{transform:transform(0,0,angle),offset:1}];
  const duration=780+i*100;
  el.animate?.(frames,{duration,easing:'linear'});
  let count=0;const changeFace=n=>{for(let j=1;j<=6;j++)el.classList.remove('die-'+j);el.classList.add('die-'+n)};
  const timer=setInterval(()=>{if(!el.isConnected){clearInterval(timer);return}changeFace((value+count++*3+i)%6+1)},95);
  setTimeout(()=>{clearInterval(timer);changeFace(value)},duration);
 });
}
function sceneJoke(seat){
 const target=sceneSeat(seat);if(!target||sceneReduced()||!jokeVisuals)return;
 const box=target.getBoundingClientRect(),overlay=document.createElement('div');
 overlay.className='patakla-effect';overlay.setAttribute('aria-hidden','true');
 // Anchor the effect to the actual on-screen name plate (not a hitbox).
 overlay.style.left=Math.max(48,Math.min(innerWidth-48,box.left+box.width/2))+'px';
 overlay.style.top=Math.max(47,box.top+box.height/2)+'px';
 overlay.innerHTML='<span class="joke-burst">✦</span><span class="joke-hand">✋</span><span class="joke-star star-a">★</span><span class="joke-star star-b">✧</span><span class="joke-star star-c">★</span><span class="joke-caption">PAT!</span>';
 document.body.append(overlay);
 target.animate?.([{translate:'0 0'},{translate:'-4px 0'},{translate:'4px 0'},{translate:'-2px 0'},{translate:'0 0'}],{duration:400});
 setTimeout(()=>overlay.remove(),1300);
}
// Eight audible dealing beats, with the cards reaching the hand on each beat.
export const CARD_SHUFFLE_MS=1400;
export const HO_DEAL_BEATS=8, HO_DEAL_INTERVAL=130, HO_DEAL_FLIGHT=180;
let sceneDealKey='',sceneDealUntil=0;
function sceneDealRound(r){const g=r?.game;return (g?.type==='hoskin'&&g.phase==='prebid'||g?.type==='batak'&&g.phase==='bid')?[r.id,g.round,g.startedAt].join(':'):''}
function sceneDealInProgress(r,tab){return tab==='table'&&!!sceneDealRound(r)&&sceneDealRound(r)===sceneDealKey&&performance.now()<sceneDealUntil}
export function hoDealWave(index,count){return Math.min(HO_DEAL_BEATS-1,Math.floor(index*HO_DEAL_BEATS/Math.max(1,count)))}
function sceneDealPacket(el,source,box,delay,back=false){
 const ghost=back?document.createElement('span'):el.cloneNode(true);
 ghost.removeAttribute('id');ghost.removeAttribute('data-ho-play');ghost.removeAttribute('data-card');
 ghost.setAttribute('aria-hidden','true');ghost.tabIndex=-1;
 ghost.classList.add('scene-flying','ho-deal-packet');if(back)ghost.classList.add('ho-deal-back');
 Object.assign(ghost.style,{left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px',margin:'0',minWidth:'0',minHeight:'0',maxWidth:'none',maxHeight:'none',opacity:'0'});
 document.body.append(ghost);sceneAnimations.add(ghost);
 const dx=source.left+source.width/2-box.left-box.width/2,dy=source.top+source.height/2-box.top-box.height/2;
 const a=ghost.animate([{transform:'translate('+dx+'px,'+dy+'px) scale(.72) rotate(-14deg)',opacity:0},{opacity:1,offset:.08},{transform:'translate(0,0) scale(1.04) rotate(1deg)',opacity:1,offset:.89},{transform:'translate(0,0) scale(1) rotate(0)',opacity:1}],{duration:HO_DEAL_FLIGHT,delay,easing:'cubic-bezier(.17,.7,.3,1)'});
 if(el)el.animate([{opacity:0},{opacity:0,offset:.97},{opacity:1}],{duration:HO_DEAL_FLIGHT,delay,fill:'backwards'});
 const done=()=>{ghost.remove();sceneAnimations.delete(ghost)};a.onfinish=done;a.oncancel=done;setTimeout(done,delay+HO_DEAL_FLIGHT+100);
}
function sceneHoDeal(r){
 const key=sceneDealRound(r),felt=sceneVisible('.'+(r.game.type==='batak'?'batak':'hoskin')+'-board .felt');
 if(!key||key===sceneDealKey||!felt||!felt.animate||sceneReduced())return;
 sceneDealKey=key;sceneDealUntil=performance.now()+CARD_SHUFFLE_MS+HO_DEAL_FLIGHT+(HO_DEAL_BEATS-1)*HO_DEAL_INTERVAL+60;
 const source=felt.getBoundingClientRect(),cards=Array.from(document.querySelectorAll('.card-table-board .player-hand .suit-cards .playing-card'));
 // Two shuffled halves interleave on the felt before the private hands are dealt.
 const w=Math.min(52,Math.max(22,source.width*.12)),h=w*1.4;
 for(let i=0;i<18;i++){
  const ghost=document.createElement('span');ghost.className='scene-flying ho-deal-back';ghost.setAttribute('aria-hidden','true');document.body.append(ghost);
  Object.assign(ghost.style,{left:(source.left+source.width/2-w/2)+'px',top:(source.top+source.height/2-h/2)+'px',width:w+'px',height:h+'px'});
  const sign=i%2?1:-1,dx=sign*w*.80,dy=(i%9-4)*.8;
  const motion=ghost.animate([{transform:'translate('+dx+'px,'+dy+'px) rotate('+sign*17+'deg)',opacity:1},{transform:'translate('+dx*.2+'px,'+dy+'px) rotate('+sign*5+'deg)',offset:.42},{transform:'translate('+dx*.6+'px,'+dy+'px) rotate('+sign*12+'deg)',offset:.67},{transform:'translate(0,0) rotate(0)',opacity:1,offset:.91},{opacity:0}],{duration:1250,delay:i%9*16,easing:'ease-in-out'});
  const done=()=>ghost.remove();motion.onfinish=done;motion.oncancel=done;setTimeout(done,CARD_SHUFFLE_MS+100);
 }
 syncAuctionAudio();setTimeout(syncAuctionAudio,Math.max(0,sceneDealUntil-performance.now()+20));
 const count=cards.length;
 cards.forEach((el,i)=>{
  const box=el.getBoundingClientRect(),clip=el.closest('.suit-cards')?.getBoundingClientRect(),delay=CARD_SHUFFLE_MS+hoDealWave(i,count)*HO_DEAL_INTERVAL;
  // Off-screen cards in horizontally scrolling fans are revealed on their beat without escaping the fan.
  if(!box.width||!box.height||!clip||box.left<clip.left-1||box.right>clip.right+1||box.bottom>innerHeight){el.animate([{opacity:0},{opacity:0,offset:.97},{opacity:1}],{duration:HO_DEAL_FLIGHT,delay,fill:'backwards'});return;}
  sceneDealPacket(el,source,box,delay);
 });
 // Opponents receive only neutral card backs; no hidden card values enter the UI.
 r.seats.forEach((seat,i)=>{
  if(!seat||i===r.seat)return;const target=sceneSeat(i);if(!target)return;
  const b=target.getBoundingClientRect(),w=Math.min(30,b.width*.38),h=w*1.4;
  if(w<8)return;
  for(let beat=0;beat<HO_DEAL_BEATS;beat++)sceneDealPacket(null,source,{left:b.left+b.width/2-w/2+(beat%3-1)*3,top:b.top+b.height/2-h/2,width:w,height:h},CARD_SHUFFLE_MS+beat*HO_DEAL_INTERVAL,true);
 });
 const controls=[...document.querySelectorAll('#hoCalculate,[data-bid],[data-bid-pass]')].filter(x=>!x.disabled);
 controls.forEach(x=>x.disabled=true);setTimeout(()=>{if(sceneDealRound(room)===key)controls.forEach(x=>{if(x.isConnected)x.disabled=false})},Math.max(0,sceneDealUntil-performance.now()));
}
function sceneHoBid(event,g,delay=0){
 const amount=event.bid??(g.bidder===event.seat?g.bid:g.bids?.[event.seat]);
 if(event.pass||!Number.isInteger(amount)||amount<=0)return;
 setTimeout(()=>{
  const seat=sceneSeat(event.seat);if(!seat||sceneReduced())return;
  const b=seat.getBoundingClientRect(),flash=document.createElement('div');
  flash.className='ho-bid-impact';flash.setAttribute('aria-hidden','true');
  flash.style.left=Math.max(58,Math.min(innerWidth-58,b.left+b.width/2))+'px';
  flash.style.top=Math.max(42,Math.min(innerHeight-45,b.top+b.height/2))+'px';
  const total=document.createElement('strong');total.textContent=String(amount);flash.append(total);
  if(event.raise>0){const add=document.createElement('small');add.textContent='+'+event.raise;flash.append(add);}
  document.body.append(flash);setTimeout(()=>flash.remove(),1450);
  seat.animate?.([{transform:'scale(1)'},{transform:'scale(1.10)',offset:.2},{transform:'scale(1)'}],{duration:370,easing:'ease-out'});
 },delay);
}
// Okey: a brief physical-style shuffle, closed stacks, then the actual public hand.
let sceneOkeyKey='',sceneOkeyUntil=0;
function sceneOkeyRound(r){const g=r?.game;return ['classic','okey'].includes(g?.type)&&g.phase==='play'&&g.actions===0?[r.id,g.round,g.startedAt].join(':'):''}
function sceneOkeyIntroInProgress(r,tab){return tab==='table'&&!!sceneOkeyRound(r)&&sceneOkeyRound(r)===sceneOkeyKey&&performance.now()<sceneOkeyUntil}
function sceneOkeyIntro(r){
 const key=sceneOkeyRound(r),felt=sceneVisible('.okey-board .felt'),stock=sceneVisible('[data-pile="stock"]')||felt;
 if(!key||key===sceneOkeyKey||!felt||!stock||!felt.animate||sceneReduced())return;
 sceneOkeyKey=key;sceneOkeyUntil=performance.now()+1740;
 const b=felt.getBoundingClientRect(),source=stock.getBoundingClientRect(),cx=source.left+source.width/2,cy=source.top+source.height/2;
 // Neutral backs represent the shuffled pile; actual hidden values never appear.
 for(let i=0;i<32;i++){
  const tile=document.createElement('span');tile.className='scene-flying okey-deal-back';tile.setAttribute('aria-hidden','true');document.body.append(tile);
  const w=Math.min(21,Math.max(12,b.width/23)),h=w*1.42;
  Object.assign(tile.style,{left:(cx-w/2)+'px',top:(cy-h/2)+'px',width:w+'px',height:h+'px',opacity:'0'});
  const x=Math.sin(i*2.399)*b.width*.37*(.45+(i%7)*.08),y=Math.cos(i*2.399)*b.height*.34;
  const pileX=(i%8-3.5)*w*.59,pileY=(Math.floor(i/8)-1.5)*h*.28;
  const anim=tile.animate([{transform:'translate(0,-45px) rotate(0deg) scale(.8)',opacity:0},{transform:'translate('+x+'px,'+y+'px) rotate('+(i*57%180-90)+'deg)',opacity:1,offset:.39},{transform:'translate('+x+'px,'+y+'px) rotate('+(i*57%180-90)+'deg)',opacity:1,offset:.49},{transform:'translate('+pileX+'px,'+pileY+'px) rotate(0deg)',opacity:1,offset:.88},{transform:'translate('+pileX+'px,'+pileY+'px)',opacity:0}],{duration:760,delay:i%8*12,easing:'ease-out'});
  const done=()=>tile.remove();anim.onfinish=done;anim.oncancel=done;setTimeout(done,1000);
 }
 const cards=Array.from(document.querySelectorAll('.okey-rack [data-select]'));
 cards.forEach((el,i)=>{
  const target=el.getBoundingClientRect(),delay=640+Math.floor(i*10/Math.max(1,cards.length))*79;
  if(target.width&&target.height&&target.bottom<=innerHeight&&target.right<=innerWidth)sceneDealPacket(el,source,target,delay);
  else el.animate?.([{opacity:0},{opacity:0,offset:.97},{opacity:1}],{duration:180,delay,fill:'backwards'});
 });
 r.seats.forEach((seat,i)=>{
  if(!seat||i===r.seat)return;const target=sceneSeat(i);if(!target)return;const q=target.getBoundingClientRect(),w=15,h=22;
  for(let j=0;j<5;j++){
   const tile=document.createElement('span');tile.className='scene-flying okey-deal-back';tile.setAttribute('aria-hidden','true');
   Object.assign(tile.style,{left:(q.left+q.width/2+(j-2)*w*.65)+'px',top:(q.bottom-h/2)+'px',width:w+'px',height:h+'px',opacity:'0'});
   document.body.append(tile);const dx=cx-q.left-q.width/2-(j-2)*w*.65,dy=cy-q.bottom;
   const a=tile.animate([{transform:'translate('+dx+'px,'+dy+'px) rotate(-12deg)',opacity:0},{opacity:1,offset:.1},{transform:'translate(0,0) rotate(0)',opacity:1}],{duration:180,delay:640+j*158,easing:'ease-out'});
   a.onfinish=()=>tile.remove();a.oncancel=()=>tile.remove();setTimeout(()=>tile.remove(),1700);
  }
 });
}
let sceneDrinkIds=new Set();
function sceneDrink(next,r){
 if(!['🍵','☕'].includes(r.emoji)||document.hidden||sceneDrinkIds.has(r.id))return;
 const index=next.seats.findIndex(s=>s?.id===r.target);
 const surface=(index>=0?sceneSeat(index):null)||sceneVisible('.felt')||sceneVisible('.tavla-board')||sceneVisible('#tableSurface');
 if(!surface)return;sceneDrinkIds.add(r.id);if(sceneDrinkIds.size>100)sceneDrinkIds.delete(sceneDrinkIds.values().next().value);const b=surface.getBoundingClientRect(),cup=document.createElement('div');cup.className='table-drink-effect '+(r.emoji==='🍵'?'tea':'coffee');
 cup.style.left=Math.max(60,Math.min(innerWidth-60,b.left+b.width/2))+'px';
 cup.style.top=Math.max(72,Math.min(innerHeight-85,b.top+b.height/2))+'px';
 cup.setAttribute('aria-hidden','true');
 const steam=document.createElement('div');steam.className='drink-steam';for(let i=0;i<3;i++)steam.append(document.createElement('i'));
 const icon=document.createElement('span');icon.className='drink-cup';icon.textContent=r.emoji==='🍵'?'🍵':'☕';
 const caption=document.createElement('strong');caption.textContent=r.emoji==='🍵'?'Çay ikramı!':'Kahve ikramı!';
 cup.append(steam,icon,caption);document.body.append(cup);setTimeout(()=>cup.remove(),5200);
}
function applySceneMotion(next,tab){
 const previous=scenePrevious;scenePrevious=next;
 if(!next||tab!=='table'||!next.game||sceneReduced())return;
 if(!previous||previous.id!==next.id)return;
 const g=next.game,old=previous.game;
 if(sceneDealRound(next)&&(!old||old.round!==g.round||old.startedAt!==g.startedAt)){sceneHoDeal(next);return;}
 if(['okey','classic'].includes(g.type)&&(!old||old.round!==g.round||old.startedAt!==g.startedAt)){sceneOkeyIntro(next);return;}
 const seen=new Set((previous.reactions||[]).map(r=>r.id));
 for(const r of next.reactions||[])if(!seen.has(r.id)){
  if(r.kind==='patakla'){const seat=next.seats.findIndex(s=>s?.id===r.target);if(seat>=0)sceneJoke(seat);}
  if(['🍵','☕'].includes(r.emoji))sceneDrink(next,r);
 }
 const events=sceneEvents(previous,next);if(!events.length)return;
 const event=events.at(-1);
 if(['hoskin','batak'].includes(g.type))events.filter(e=>e.kind==='bid'&&!e.pass).forEach((e,i)=>sceneHoBid(e,g,i*220));
 if(g.type==='tavla'){
  if(events.some(e=>e.kind==='roll'))sceneRollDice();
  if(old&&['move','quick','undo'].includes(event.kind)){
   const changes=changedCheckerPoints(old,g,event.seat);
   const source=changes.from[0]===-1?sceneVisible('.tavla-bar-pile.bg-source')||sceneSeat(event.seat):sceneVisible('[data-bg-point="'+changes.from[0]+'"]');
   for(const n of changes.to){
    const target=n===24?sceneVisible(event.seat===next.seat?'.my-trough .tavla-checker:last-child':'.opponent-trough .tavla-checker:last-child'):sceneVisible('[data-bg-point="'+n+'"] .tavla-checker:last-child');
    sceneFly(target,source||sceneSeat(event.seat),390);
   }
  }
 }else if(['okey','classic'].includes(g.type)){
  for(const e of events.filter(x=>x.kind==='discard'||x.kind==='finish'||x.kind==='return')){
   sceneFly(sceneVisible('[data-discard-seat="'+e.seat+'"] .pile-face'),sceneSeat(e.seat),320);
  }
  if(event.kind==='draw'&&event.seat===next.seat){
   const newTile=g.hand?.find(c=>!old?.hand?.includes(c));if(newTile!==undefined)sceneFly(sceneVisible('[data-select="'+newTile+'"]'),sceneVisible('[data-pile="stock"]'),360);
  }
 }else if(event.kind==='play'){
  if(g.type==='batak'&&old){
   for(let i=0;i<(g.won?.length||0);i++){
    if(g.won[i]>(old.won?.[i]||0)){
     const pile=sceneVisible('[data-batak-pile-seat="'+i+'"]'),center=sceneVisible('.batak-board .felt');
     Array.from(pile?.querySelectorAll('.batak-pile-card')||[]).slice(-4).forEach(el=>sceneFly(el,center,230));
    }
   }
  }
  const flight=typeof localCardFlight!=='undefined'&&localCardFlight;
  const direct=flight&&flight.room===next.id&&flight.round===g.round&&flight.seat===event.seat&&Date.now()-flight.at<2500;
  const source=direct?{getBoundingClientRect:()=>({left:flight.x,top:flight.y,width:1,height:1})}:sceneSeat(event.seat);
  sceneFly(sceneVisible('[data-trick-seat="'+event.seat+'"] .playing-card'),source,direct?(flight.kind==='flick'?105:120):340);
  if(direct)localCardFlight=null;
 }
}
