// Both result banners and voices use the same public outcome.
export function tableResult(g,seat,rules={}){
 if(!g||seat===null||seat===undefined)return 'draw';
 const team=rules.teams||g.rules?.teams;
 if(g.matchWinners)return g.matchWinners.includes(seat)?'win':'loss';
 if(g.type==='hoskin'&&g.matchWinner!==undefined)return (g.matchWinner===seat||team&&g.matchWinner%2===seat%2)?'win':'loss';
 if(g.outcomes?.[seat])return g.outcomes[seat];
 if(['hoskin','batak'].includes(g.type)&&Number.isInteger(g.bidder)&&Number.isFinite(g.delta?.[g.bidder])){
  const same=seat===g.bidder||team&&seat%2===g.bidder%2;return !!same===(g.delta[g.bidder]>=0)?'win':'loss';
 }
 if(!Number.isInteger(g.winner))return 'draw';
 return g.winner===seat||team&&g.winner%2===seat%2?'win':'loss';
}
// The sound plan consumes only accepted, public action names, never a hidden card or tile.
export function gameSoundPlan(previous,next){
 if(!previous||!next||previous.id!==next.id||!next.game)return [];
 const old=previous.game,g=next.game;
 if(!old||old.round!==g.round||old.startedAt!==g.startedAt){
  return g.phase==='done'?[]:['hoskin','batak'].includes(g.type)?['card-deal']:['okey','classic'].includes(g.type)?['tile-deal']:g.type==='tavla'?['turn']:['card-draw','turn'];
 }
 const previousSeq=old.soundSeq||0;
 const events=(g.soundEvents||[]).filter(e=>e.seq>previousSeq);
 const cues=[];
 const add=c=>{if(c&&!cues.includes(c))cues.push(c)};
 for(const e of events){
  if(['okey','classic'].includes(g.type)){
   if(e.kind==='draw')add('tile-draw');if(e.kind==='open')add('open');
   if(['discard','return','finish'].includes(e.kind))add('tile-throw');
   else if(['open','meld','extend'].includes(e.kind))add('tile-discard');
  }else if(['hoskin','batak'].includes(g.type)){
   if(e.kind==='play')add('card-discard');if(e.kind==='bury-take')add('card-draw');
   if(['calc-ready','begin','bury','declare'].includes(e.kind))add('ho-ready');
   if(['bid','bid-pass'].includes(e.kind)&&e.pass)cues.push(e.temporary?'auction-skip':'bid-pass');
   if(e.kind==='confirm-bid'||e.auctionFinal)add('bid-final');
   if(e.kind==='bid'&&!e.pass)cues.push('ho-bid');
  }else if(g.type==='tavla'){if(e.kind==='roll')add('dice-roll');if(['move','quick','undo'].includes(e.kind))add('checker-slide')}else if(e.kind==='play')add('card-discard');
 }
 if(g.type==='hoskin'&&old.phase==='prebid'&&g.phase==='bid')add('ho-auction');
 // Old in-progress games may lack an event history; rely on visible state for transition.
 if(g.phase==='done'&&old.phase!=='done'){const result=tableResult(g,next.seat,next.rules);add(result==='win'?'result-win':result==='loss'?'result-loss':'finish');}
 if(g.phase!=='done'&&(old.turn!==g.turn||events.some(e=>e.turnChanged)))add('turn');
 return cues;
}
export function countdownCue(room,now){
 const g=room?.game;
 if(!g||g.phase==='done'||['prebid','bid','bid-confirm','start-confirm','bury-take','bury-select'].includes(g.phase)||(['classic','okey'].includes(g.type)&&g.step==='draw')||room.seat===null||room.seat!==g.turn||!g.turnLimit||!g.turnStartedAt)return null;
 const sec=Math.max(0,Math.ceil(g.turnLimit-(now-g.turnStartedAt)/1000));
 if(sec>10||sec===0)return null;
 return {key:[room.id,g.round,g.turn,g.phase,g.turnStartedAt,sec].join(':'),seconds:sec};
}
// Preferences belong to each listening device, not the shared room.
export const effectPreferences=[
 ['dice','Zar sesi','tile'],['cardDeal','Kâğıt karıştırma ve dağıtma','card'],
 ['cardDraw','Kâğıt çekme','card'],['cardDiscard','Kâğıt atma','card'],
 ['tile','Okey taşı sesi','tile'],['checker','Tavla pulu sesi','tile'],
 ['manual','Özel buton sesleri',null],['turn','Sıra değişikliği sesi',null],
 ['timer','Süre uyarısı',null],['celebration','El açma, bitirme ve kutlama',null],
 ['reaction','Şaka ve emoji sesleri',null],['auction','İhale sesleri ve müziği','card'],
 ['menu','Menü dokunma sesi',null]
];
export function readEffectPreferences(read){
 return Object.fromEntries(effectPreferences.map(([k,,legacy])=>[k,(read(k)??(legacy?read(legacy):null))!=='off']));
}
export function effectPreset(diceOnly=false){
 return Object.fromEntries(effectPreferences.map(([k])=>[k,diceOnly&&k==='dice']));
}
export function effectAllowed(kind,prefs){
 if(!prefs.master)return false;
 if(kind==='dice-roll')return (prefs.dice??prefs.tile)!==false;
 if(kind==='checker-slide')return (prefs.checker??prefs.tile)!==false;
 if(kind.startsWith('tile-'))return prefs.tile!==false;
 if(kind==='card-deal'||kind==='card-shuffle')return (prefs.cardDeal??prefs.card)!==false;
 if(kind==='card-draw')return (prefs.cardDraw??prefs.card)!==false;
 if(kind==='card-discard')return (prefs.cardDiscard??prefs.card)!==false;
 if(kind==='auction-skip'||kind.startsWith('ho-')||kind.startsWith('bid-')||kind==='auction-tension')return (prefs.auction??prefs.card)!==false;
 if(kind.startsWith('manual-'))return prefs.manual!==false;
 if(kind==='menu-click')return prefs.menu!==false;
 if(kind==='turn')return prefs.turn!==false;
 if(kind==='open'||kind==='finish'||kind.startsWith('result-'))return prefs.celebration!==false;
 if(kind==='bam'||kind==='sip')return prefs.reaction!==false;
 if(kind==='tick'||kind==='urgent')return prefs.timer!==false;
 return false;
}
export function backgroundTrack(room,mode,hidden,manualPlaying){
 if(hidden||manualPlaying||!room||room.type==='chat'||!room.game||room.game.phase==='done')return null;
 return mode==='default'?'/game-music/lounge.mp3':mode==='folk'?'/game-music/folk.mp3':null;
}

// Key is stable during PAS and every raise, and cleared outside the bidding table.
export function auctionAudioKey(room,tab,hidden,prefs){
 const g=room?.game;
 return !hidden&&tab==='table'&&effectAllowed('auction-tension',prefs)&&['batak','hoskin'].includes(g?.type)&&['bid','bid-confirm'].includes(g.phase)?[room.id,g.round,g.startedAt??''].join(':'):'';
}
