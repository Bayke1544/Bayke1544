export function okeyTile(c,g){if(c>=104)return {rank:g.indicatorRank===13?1:g.indicatorRank+1,color:g.indicatorColor,wild:false,falseJoker:true};let rank=c%13+1,color=Math.floor(c/13)%4;return {rank,color,wild:color===g.indicatorColor&&rank===(g.indicatorRank===13?1:g.indicatorRank+1)}}
export function validateMeld(ids,g,pair=false){
  if(!Array.isArray(ids)||new Set(ids).size!==ids.length)return null;
  const ts=ids.map(c=>(okeyTile(c,g))), solid=ts.filter(t=>!t.wild),w=ts.length-solid.length;
  if(!solid.length)return null;
  if(pair){return ts.length===2&&solid.every(t=>t.rank===solid[0].rank&&t.color===solid[0].color)?solid[0].rank*2:null}
  if(ids.length<3||ids.length>13)return null;
  if(ids.length<=4&&solid.every(t=>t.rank===solid[0].rank)&&new Set(solid.map(t=>t.color)).size===solid.length)return solid[0].rank*ids.length;
  if(!solid.every(t=>t.color===solid[0].color)||new Set(solid.map(t=>t.rank)).size!==solid.length)return null;
  for(let start=1;start<=14-ids.length;start++){let seq=Array.from({length:ids.length},(_,i)=>start+i);if(solid.every(t=>seq.includes(t.rank)))return seq.reduce((a,b)=>a+b,0)}
  return null;
}

// Classic Okey permits 1 at the high end of a run (12–13–1), not a wrap like 13–1–2.
export function validateClassicMeld(ids,g,pair=false){
 const value=validateMeld(ids,g,pair);if(value!==null)return value;
 const ts=ids.map(c=>okeyTile(c,g)),solids=ts.filter(t=>!t.wild);
 if(pair)return ids.length===2&&ts.every(t=>t.wild)&&new Set(ids).size===2?2:null;
 if(ids.length<3||ids.length>13||!solids.length||new Set(ids).size!==ids.length)return null;
 if(!solids.every(t=>t.color===solids[0].color)||new Set(solids.map(t=>t.rank)).size!==solids.length)return null;
 const seq=Array.from({length:ids.length-1},(_,i)=>15-ids.length+i).concat(1);
 return solids.every(t=>seq.includes(t.rank))?seq.reduce((sum,n)=>sum+n,0):null;
}

// The opening threshold is computed from actual opening declarations, never later extensions.
// A partner who has already opened waives the escalating requirement for their teammate.
export function okeyOpeningMinimum(g,seat){
 if(!g.rules?.escalating)return 101;
 if(g.rules.teams&&g.opened?.[(seat+2)%4])return 101;
 const highest=Math.max(0,...(g.openingValues||[]).filter(Number.isFinite));
 return Math.max(101,highest+1);
}

// Fix a joker's represented rank/color when a group is laid out. Later players
// may extend the ends (or fill an unused color of a set), never silently move it.
export function placedOkeyMeld(cards,g,pair=false){
 if(validateMeld(cards,g,pair)===null)return null;
 const tiles=cards.map(c=>({card:c,...okeyTile(c,g)})),solid=tiles.filter(t=>!t.wild),jokers=tiles.filter(t=>t.wild);
 if(pair)return {kind:'pair',slots:tiles.map(t=>({card:t.card,rank:solid[0].rank,color:solid[0].color}))};
 const sameRank=cards.length<=4&&solid.every(t=>t.rank===solid[0].rank)&&new Set(solid.map(t=>t.color)).size===solid.length;
 if(sameRank){
  const slots=solid.map(t=>({card:t.card,rank:t.rank,color:t.color}));
  for(const t of jokers){const color=[0,1,2,3].find(c=>!slots.some(s=>s.color===c));slots.push({card:t.card,rank:solid[0].rank,color})}
  return {kind:'set',slots:slots.sort((a,b)=>a.color-b.color)};
 }
 const ranks=Array.from({length:13-cards.length+1},(_,i)=>i+1).find(start=>solid.every(t=>t.rank>=start&&t.rank<start+cards.length));
 const spare=[...jokers],slots=Array.from({length:cards.length},(_,i)=>{const rank=ranks+i;return {card:(solid.find(t=>t.rank===rank)??spare.shift()).card,rank,color:solid[0].color}});
 return {kind:'run',slots};
}
export function okeyMeldExtension(m,c,g){
 if(!m||m.pair||m.cards.includes(c))return null;
 const layout=m.layout??placedOkeyMeld(m.cards,g);if(!layout||layout.kind==='pair')return null;
 const t=okeyTile(c,g),slots=layout.slots,first=slots[0],last=slots.at(-1);
 let target;
 if(layout.kind==='set'){
  if(slots.length>=4||!t.wild&&t.rank!==first.rank)return null;
  const color=t.wild?[0,1,2,3].find(x=>!slots.some(s=>s.color===x)):t.color;
  if(slots.some(s=>s.color===color))return null;
  target={card:c,rank:first.rank,color};
 }else{
  if(!t.wild&&t.color!==first.color)return null;
  const ends=[first.rank-1,last.rank+1].filter(rank=>rank>=1&&rank<=13);
  const rank=t.wild?ends[0]:t.rank;
  if(!ends.includes(rank))return null;
  target={card:c,rank,color:first.color};
 }
 const next=[...slots,target].sort((a,b)=>layout.kind==='set'?a.color-b.color:a.rank-b.rank);
 return {kind:layout.kind,slots:next};
}
export function okeyIsWorkable(c,g){return g.type==='okey'&&!!g.melds?.some(m=>okeyMeldExtension(m,c,g)!==null)}
