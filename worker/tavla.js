// Turkish tavla: the server owns the dice, board and move validation.
const bgSign=p=>p===0?1:-1;
const bgHome=(p,i)=>p===0?i<6:i>=18;
function bgDie(){const x=new Uint32Array(1);do{crypto.getRandomValues(x)}while(x[0]>=4294967292);return x[0]%6+1}
export function bgNew(round=1){
 const board=Array(24).fill(0);
 for(const [i,n] of [[23,2],[12,5],[7,3],[5,5]]){board[i]=n;board[23-i]=-n}
 return {type:'tavla',confirmTurn:true,round,phase:'play',turn:0,step:'opening',board,bar:[0,0],off:[0,0],dice:[],remaining:[],hands:[[],[]],actions:0,notice:'Açılış zarını at.'}
}
function bgSingle(board,bar,off,p,die){
 const s=bgSign(p),out=[],sources=bar[p]>0?[-1]:board.flatMap((n,i)=>n*s>0?[i]:[]);
 const canOff=bar[p]===0&&board.every((n,i)=>n*s<=0||bgHome(p,i));
 for(const from of sources){
  const to=from===-1?(p===0?24-die:die-1):from-s*die;
  if(to>=0&&to<24){if(board[to]*s>=-1)out.push({from,to,die});continue}
  if(!canOff||from===-1)continue;
  const exact=p===0?from+1:24-from;
  const further=board.some((n,i)=>n*s>0&&(p===0?i>from:i<from));
  if(die===exact||(die>exact&&!further))out.push({from,to:24,die});
 }
 return out
}
function bgApply(board,bar,off,p,m){
 const b=[...board],r=[...bar],o=[...off],s=bgSign(p);
 if(m.from===-1)r[p]--;else b[m.from]-=s;
 if(m.to===24)o[p]++;else{if(b[m.to]===-s){b[m.to]=0;r[1-p]++}b[m.to]+=s}
 return [b,r,o]
}
function bgSequences(board,bar,off,p,dice){
 let tails=[];
 for(const d of new Set(dice)){
  for(const m of bgSingle(board,bar,off,p,d)){
   const [b,r,o]=bgApply(board,bar,off,p,m),rest=[...dice];rest.splice(rest.indexOf(d),1);
   for(const tail of bgSequences(b,r,o,p,rest))tails.push([m,...tail])
  }
 }
 if(!tails.length)return [[]];
 const max=Math.max(...tails.map(t=>t.length));return tails.filter(t=>t.length===max)
}
export function bgLegal(g){
 if(g.phase!=='play'||g.step!=='move'||!g.remaining.length)return [];
 let seq=bgSequences(g.board,g.bar,g.off,g.turn,g.remaining);
 if(seq[0]?.length===1){const high=Math.max(...seq.map(s=>s[0].die));seq=seq.filter(s=>s[0].die===high)}
 return [...new Map(seq.filter(s=>s.length).map(s=>[JSON.stringify(s[0]),s[0]])).values()]
}
function bgEndTurn(g){g.turn=1-g.turn;g.step='roll';g.remaining=[];g.notice='Sıra diğer oyuncuda.'}
function bgMove(g,p,m){
 [g.board,g.bar,g.off]=bgApply(g.board,g.bar,g.off,p,m);g.remaining.splice(g.remaining.indexOf(m.die),1);
 if(g.off[p]===15){
  const loser=1-p,loserInHome=g.board.some((n,i)=>n*bgSign(loser)>0&&bgHome(p,i));
  const points=g.off[loser]>0?1:g.bar[loser]>0||loserInHome?3:2;
  if(g.confirmTurn){g.pendingWin={winner:p,points};g.step='confirm';g.remaining=[];g.notice='Bitirişi ✓ ile onayla.';}else bgFinish(g,p,points);
 }else if(!g.remaining.length||!bgLegal(g).length){if(g.confirmTurn){g.step='confirm';g.notice='Hamleni ✓ ile onayla.'}else bgEndTurn(g);}
}
function bgFinish(g,p,points){g.phase='done';g.winner=p;g.delta=p===0?[points,0]:[0,points];g.notice=points===1?'El bitti.':points===2?'Mars!':'Katmerli mars!';g.remaining=[];g.undoMoves=[];delete g.pendingWin;}
export function bgAction(g,p,a){
 const assert=(x,msg)=>{if(!x)throw Object.assign(new Error(msg),{status:400})};
 assert(g?.phase==='play','El tamamlandı.');
 if(a.kind==='undo'){
  const old=g.undoMoves?.at(-1);
  assert(old&&old.seat===p,'Rakip zar attı veya geri alınabilecek hamle yok.');
  g.undoMoves.pop();delete g.pendingWin;g.board=old.board;g.bar=old.bar;g.off=old.off;g.remaining=old.remaining;g.turn=p;g.step='move';
  g.undoChoice={seat:p,from:old.from,die:old.die};g.notice='Hamle geri alındı.';g.actions++;return;
 }
 assert(g.turn===p,'Sıra sende değil.');
 if(a.kind==='roll'){
  assert(g.step==='roll'||g.step==='opening','Önce zarlarını oyna.');const opening=g.step==='opening';let a=bgDie(),b=bgDie();if(opening){while(a===b){a=bgDie();b=bgDie()}g.turn=a>b?0:1}g.dice=[a,b];g.remaining=a===b?[a,a,a,a]:[a,b];g.step='move';g.notice=opening?'Açılış zarı atıldı.':'Zarlar atıldı.';g.undoMoves=[];g.undoChoice=null;
 }else if(a.kind==='confirm'){
  assert(g.confirmTurn&&(g.step==='confirm'||g.step==='move'&&!bgLegal(g).length),'Önce mümkün olan hamleleri tamamla.');
  if(g.pendingWin)bgFinish(g,p,g.pendingWin.points);else{g.undoMoves=[];g.undoChoice=null;bgEndTurn(g);}
 }else if(a.kind==='pass'){
  assert(g.step==='move'&&!bgLegal(g).length,'Oynayabileceğin hamle var.');assert(!g.confirmTurn,'Hamleni ✓ ile onayla.');g.undoMoves=[];g.undoChoice=null;bgEndTurn(g);
 }else if(a.kind==='move'||a.kind==='quick'){
  const legal=bgLegal(g);let m;
  if(a.kind==='quick'){
   const list=legal.filter(x=>x.from===a.from).sort((x,y)=>y.die-x.die);
   // After undo, the same source prefers the smaller legal die, never an illegal move.
   const choice=g.undoChoice;
   m=choice?.seat===p&&choice.from===a.from?list.find(x=>x.die<choice.die)||list[0]:list[0];
  }else m=legal.find(x=>x.from===a.from&&x.to===a.to&&x.die===a.die);
  assert(m,'Bu hamle zar ve tavla kurallarına uygun değil.');
  if(g.undoMoves?.at(-1)?.seat!==p)g.undoMoves=[];
  g.undoMoves.push({seat:p,board:[...g.board],bar:[...g.bar],off:[...g.off],remaining:[...g.remaining],from:m.from,die:m.die});
  g.undoChoice=null;const collect=a.kind==='quick'&&m.to===24&&g.dice[0]===g.dice[1];
  bgMove(g,p,m);
  // Doubles: bear off as many as the remaining legal dice allow, without moving other checkers.
  if(collect)while(g.phase==='play'&&g.turn===p&&g.step==='move'){
   const next=bgLegal(g).filter(x=>x.to===24).sort((x,y)=>Number(y.from===m.from)-Number(x.from===m.from))[0];if(!next)break;bgMove(g,p,next);
  }
  if(g.phase==='done')g.undoMoves=[];
 }else assert(false,'Geçersiz tavla hamlesi.');
 g.actions++;
}
export function bgBot(g){
 if(g.step==='roll'||g.step==='opening')return {kind:'roll'};const m=bgLegal(g);if(!m.length)return {kind:g.confirmTurn?'confirm':'pass'};
 const p=g.turn,s=bgSign(p);
 const score=x=>{
  const n=x.from<0?0:g.board[x.from]*s, target=x.to===24?0:g.board[x.to]*s;
  const distance=x.from<0?25:p===0?x.from+1:24-x.from;
  // Advance rear checkers, close points safely, and limit exposed single checkers.
  let value=x.die*.8+distance*.55+(x.from===-1?18:0)+(x.to===24?35:0)+(target===1?8:0)+(target===-1?5:0)+(n===1?4:0)-(n===2?5:0);
  if(x.to!==24&&target<=0){
   const threatened=g.board.some((v,i)=>v*s<0&&(p===0?x.to-i:i-x.to)>0&&(p===0?x.to-i:i-x.to)<=6);
   if(threatened||g.bar[1-p]>0&&bgHome(p,23-x.to))value-=8;
  }
  return value;
 };
 return {kind:'move',...m.sort((a,b)=>score(b)-score(a))[0]}
}
export function bgPublic(g,seat){const {hands,undoMoves,undoChoice,scoreEntries,...state}=g;return {...state,hand:[],counts:g.off.map(n=>15-n),legal:seat===g.turn?bgLegal(g):[],canUndo:g.phase==='play'&&undoMoves?.at(-1)?.seat===seat,preferSmallFrom:undoChoice?.seat===seat?undoChoice.from:null}}
