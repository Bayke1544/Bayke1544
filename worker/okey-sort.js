import {okeyTile,validateMeld,validateClassicMeld,okeyOpeningMinimum} from './okey-rules.js';

// Physical IDs are preserved, including duplicates and genuine/sahte Okey.
export function sortOkeyByColor(hand,g){
 return [...hand].sort((a,b)=>{
  const x=okeyTile(a,g),y=okeyTile(b,g);
  return Number(x.wild)-Number(y.wild)||x.color-y.color||x.rank-y.rank||a-b;
 });
}
function orderOkeyGroup(cards,g,mode,value){
 const solids=cards.filter(c=>!okeyTile(c,g).wild),jokers=cards.filter(c=>okeyTile(c,g).wild);
 if(mode==='pairs'||!solids.length)return [...cards];
 const details=solids.map(c=>okeyTile(c,g));
 if(cards.length<=4&&details.every(t=>t.rank===details[0].rank)&&new Set(details.map(t=>t.color)).size===details.length)return [...solids,...jokers];
 const seqs=[];for(let start=1;start<=14-cards.length;start++)seqs.push(Array.from({length:cards.length},(_,i)=>start+i));
 if(g.type==='classic')seqs.push(Array.from({length:cards.length-1},(_,i)=>15-cards.length+i).concat(1));
 const seq=seqs.find(ranks=>ranks.reduce((sum,n)=>sum+n,0)===value&&details.every(t=>ranks.includes(t.rank)));
 if(!seq)return [...cards];
 const spare=[...jokers];return seq.map(rank=>solids.find(c=>okeyTile(c,g).rank===rank)??spare.shift());
}
function candidateGroups(h,g,mode){
 const candidates=[],n=h.length,indices=[];
 // Runs of six or more can be split into valid 3–5 tile runs; this keeps the search compact.
 const lengths=mode==='pairs'?[2]:[3,4,5];
 const walk=(st,left,mask)=>{
  if(!left){const cards=indices.map(i=>h[i]),value=(g.type==='classic'?validateClassicMeld:validateMeld)(cards,g,mode==='pairs');
   if(value!==null)candidates.push({mask,cards,value,count:cards.length});return}
  for(let i=st;i<=n-left;i++){indices.push(i);walk(i+1,left-1,mask|(1<<i));indices.pop()}
 };
 for(const len of lengths)walk(0,len,0);
 return candidates;
}
function preferred(a,b,mode){
 // Favor high-scoring playable 101 series; ties arrange more tiles. Pair mode maximizes pairs.
 return mode==='pairs'?(a.count>b.count||a.count===b.count&&a.value>b.value):(a.value>b.value||a.value===b.value&&a.count>b.count);
}
export function arrangeOkey(hand,g,mode='sets',budget=35000){
 const h=sortOkeyByColor(hand,g);
 if(mode==='color'||h.length<2||h.length>22)return {groups:[],leftovers:h,value:0,count:0,complete:false};
 const cs=candidateGroups(h,g,mode),by=Array.from({length:h.length},()=>[]);
 for(const c of cs)for(let i=0;i<h.length;i++)if(c.mask&(1<<i))by[i].push(c);
 for(const list of by)list.sort((a,b)=>b.value-a.value||b.count-a.count);
 const memo=new Map(),zero={count:0,value:0,groups:[]};let visited=0,limited=false;
 const rec=mask=>{
  if(!mask)return zero;if(memo.has(mask))return memo.get(mask);
  if(++visited>budget){limited=true;return zero}
  const bit=mask&-mask,i=31-Math.clz32(bit);
  let best=zero;
  // Evaluate groups first, so the bounded fallback still gives useful arrangements.
  for(const c of by[i]){
   if((mask&c.mask)!==c.mask)continue;
   const rest=rec(mask^c.mask),option={count:c.count+rest.count,value:c.value+rest.value,groups:[c.cards,...rest.groups]};
   if(preferred(option,best,mode))best=option;
  }
  const skipped=rec(mask^bit);if(preferred(skipped,best,mode))best=skipped;
  memo.set(mask,best);return best;
 };
 const best=rec((1<<h.length)-1),used=new Set(best.groups.flat());
 return {groups:best.groups.map(cards=>orderOkeyGroup(cards,g,mode,(g.type==='classic'?validateClassicMeld:validateMeld)(cards,g,mode==='pairs'))),leftovers:h.filter(c=>!used.has(c)),value:best.value,count:best.count,complete:!limited};
}
// Winning validation requires an exact cover, not merely the high-scoring arrangement.
function classicCoverOptions(hand,g){
 const h=sortOkeyByColor(hand,g),wins=new Map(),all=(1<<h.length)-1;
 for(const mode of ['pairs','sets']){
  const cs=candidateGroups(h,{...g,type:'classic'},mode),by=Array.from({length:h.length},()=>[]);
  for(const c of cs)for(let i=0;i<h.length;i++)if(c.mask&(1<<i))by[i].push(c.mask);
  const memo=new Map([[0,true]]);
  const solve=mask=>{if(memo.has(mask))return memo.get(mask);const i=31-Math.clz32(mask&-mask);for(const m of by[i])if((mask&m)===m&&solve(mask^m)){memo.set(mask,true);return true}memo.set(mask,false);return false};
  if(h.length===14&&solve(all))return mode;
  if(h.length===15)for(let i=0;i<h.length;i++)if(!wins.has(h[i])&&solve(all^(1<<i)))wins.set(h[i],mode);
 }
 return h.length===15?wins:null;
}
export function classicWinning(hand,g){
 return hand.length===14&&new Set(hand).size===14?classicCoverOptions(hand,g):null;
}
export function classicDiscardOptions(hand,g){
 return hand.length===15&&new Set(hand).size===15?classicCoverOptions(hand,g):new Map();
}
export function okeyOpeningPlan(plan,g,hand,mode){
 // Opening must leave at least one discard and use the left-hand tile when required.
 let list=[...plan.groups].sort((a,b)=>Number(b.includes(g.takenTile))-Number(a.includes(g.takenTile))).slice(0,mode==='pairs'?Math.floor((hand.length-1)/2):7);
 if(list.flat().length>=hand.length){
  const idx=list.map((group,i)=>({i,value:validateMeld(group,g,mode==='pairs')})).filter(({i})=>!list[i].includes(g.takenTile)).sort((a,b)=>a.value-b.value)[0]?.i;
  if(idx!==undefined)list=list.filter((_,i)=>i!==idx);
 }
 const flat=list.flat(),value=list.reduce((n,group)=>n+validateMeld(group,g,mode==='pairs'),0);
 return {groups:list,value,canOpen:flat.length<hand.length&&(!g.fromDiscard||flat.includes(g.takenTile))&&(mode==='pairs'?list.length>=5:value>=okeyOpeningMinimum(g,g.turn))};
}
export function okeyTapIsDouble(previous,key,at,windowMs=420){
 return !!previous&&previous.key===key&&at>=previous.at&&at-previous.at<=windowMs;
}

// Put full tile groups into either rack row, keeping each group together whenever possible.
export function okeyRackLayout(plan,width,balanced=false){
 const groups=plan.groups.map((cards,index)=>({cards,index})),loose=[...plan.leftovers];
 let bestMask=0,best=-1,firstTarget=width;
 for(let mask=0;mask<(1<<groups.length);mask++){
  let n=0,other=0;groups.forEach((g,i)=>{if(mask&(1<<i))n+=g.cards.length;else other+=g.cards.length});
  if(n>width||other>width)continue;
  const total=n+other+loose.length, target=balanced?Math.max(n,total-width,Math.min(Math.ceil(total/2),width,n+loose.length,total-other)):width;
  const firstLoose=Math.min(target-n,loose.length),secondLoose=loose.length-firstLoose;
  if(other+secondLoose>width)continue;
  const score=balanced?2*width-Math.abs(total-2*(n+firstLoose)):n;
  if(score>best){best=score;bestMask=mask;firstTarget=target}
 }
 const row=(first)=>{
  const cells=groups.filter((_,i)=>Boolean(bestMask&(1<<i))===first).flatMap(({cards,index})=>cards.map((card,j)=>({card,group:index,start:j===0,end:j===cards.length-1})));
  if(!first&&best<0)return cells.concat(loose.splice(0).map(card=>({card})));
  while(cells.length<(first?firstTarget:width)&&loose.length)cells.push({card:loose.shift()});
  while(cells.length<width)cells.push(null);
  return cells;
 };
 if(best<0){const all=groups.flatMap(({cards,index})=>cards.map((card,j)=>({card,group:index,start:j===0,end:j===cards.length-1}))).concat(loose.map(card=>({card})));while(all.length<width*2)all.push(null);return all}
 return [...row(true),...row(false)];
}

// Colour arrangement: keep each colour intact if it fits. Prefer three groups
// above and the fourth below, otherwise use two balanced rows without slicing groups.
export function okeyColorRackLayout(plan,g,width){
 const bins=Array.from({length:4},(_,color)=>plan.leftovers.filter(c=>okeyTile(c,g).color===color)).filter(a=>a.length);
 const count=bins.reduce((n,a)=>n+a.length,0);
 let best=null;
 for(let mask=0;mask<(1<<bins.length);mask++){
  const above=bins.filter((_,i)=>mask&(1<<i)),below=bins.filter((_,i)=>!(mask&(1<<i)));
  const n=above.reduce((sum,a)=>sum+a.length,0);
  if(n>width||count-n>width)continue;
  const score=100*(above.length===3&&below.length===1?1:0)-Math.abs(count-2*n)+(above.length&&below.length?10:0)+(mask===(1<<(bins.length-1))-1?1:0);
  if(!best||score>best.score)best={above,below,score};
 }
 if(!best)return okeyRackLayout(plan,width,true);
 const row=groups=>{const a=groups.flat().map(card=>({card}));while(a.length<width)a.push(null);return a};
 return [...row(best.above),...row(best.below)];
}
