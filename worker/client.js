'use strict';
const $=id=>document.getElementById(id), app=$('app'), dlg=$('dialog'), dc=$('dialogContent');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let room=null,token='',tab='table',pollTimer=null,pollBusy=false,pollAbort=null,busy=false,connected=true,selected=[],groups=[],lastAction='',installEvent=null,toastTimer=null,lobbyTimer=null,lobbyBusy=false,roomEpoch=0;
// Short effects use their own audio graph; voice chat and music are untouched.
let effectsEnabled=localStorage.getItem('kahve.effects')!=='off',effectsContext=null,effectsLoad=null,effectBuffers=new Map(),lastTickKey='',auctionLoop=null,auctionLoopGain=null,auctionLoopKey='';
const effectNames=['tile-draw','tile-discard','card-draw','card-discard','open','finish','bam','wow','ooo','aaa','oley','sip','auction-tension','card-shuffle'];
const effectPrefs=readEffectPreferences(k=>localStorage.getItem('kahve.effect.'+k));
const effectEnabledFor=k=>effectAllowed(k,{master:effectsEnabled,...effectPrefs});
const effectOutputs=new Map();
function effectOutput(kind,ctx){
 if(!effectOutputs.has(kind)){const node=ctx.createGain();node.gain.value=effectEnabledFor(kind)?1:0;node.connect(ctx.destination);effectOutputs.set(kind,node)}
 return effectOutputs.get(kind);
}
function applyEffectSettings(){
 for(const [kind,node] of effectOutputs)node.gain.value=effectEnabledFor(kind)?1:0;
 if(!effectEnabledFor('result-win'))window.speechSynthesis?.cancel();
 syncAuctionAudio();
}
function saveEffectSettings(){
 localStorage.setItem('kahve.effects',effectsEnabled?'on':'off');
 for(const [key,value] of Object.entries(effectPrefs))localStorage.setItem('kahve.effect.'+key,value?'on':'off');
 if(effectsEnabled)unlockEffects();applyEffectSettings();
}

let vibrationEnabled=localStorage.getItem('kahve.vibration')!=='off';
let jokeVisuals=localStorage.getItem('kahve.jokeVisuals')!=='off';
let sceneDepth=localStorage.getItem('kahve.sceneDepth')!=='off';document.body.classList.toggle('scene-depth',sceneDepth);
const YON_RADIO_URL='https://yonradyo.com.tr/';
const YON_RADIO_SITE=YON_RADIO_URL;
const YON_RADIO_STREAM='https://stream.radyolarburada.com/radio/8020/yonradyo';
const YON_RADIO_WIDGET='https://radiomixer.net/es/tur/ynradyo/embed';
const DEFAULT_MUSIC_URL='https://www.youtube.com/';
const DEFAULT_MUSIC_NAME='YouTube';
const PREVIOUS_MUSIC_URL='https://www.youtube.com/watch?v=zqi1IggVXCk';
const LOCAL_MUSIC_URL=location.origin+'/game-music/folk.mp3';
const LOCAL_MUSIC_NAME='Kahve Zamanı · Müzik';
let gameBgMode='off';
let gameBgVolume=Number(localStorage.getItem('kahve.bgVolume')??'.16');
if(!Number.isFinite(gameBgVolume)||gameBgVolume<0||gameBgVolume>1)gameBgVolume=.16;
let musicAttempt=0,musicName=DEFAULT_MUSIC_NAME,musicMessage='',selectedMusicLink=DEFAULT_MUSIC_URL,radioFallbackAvailable=false;
let musicSourceWindow=null,musicSourceWatch=null,musicExternalDetached=false,selectedTurkuTrack=null,turkuLoading=false;
let inlineYoutubePlayer=null,youtubeApiPromise=null,youtubeDockManualResize=false;
let musicListenMode='table',tableMusicMuted=false,sharedPlayback=false,sharedMusicKey='',sharedBlocked=false,tableClockOffset=0,lastMusicVolume=.16;
let nativeSharedPaused=false,nativeSessionEnabled=false,nativeSessionTitle='';
let musicBubblePosition={x:1,y:0},musicBubbleDrag=null;
try{const savedYoutube=localStorage.getItem('kahve.youtubeVideo');if(savedYoutube&&youtubeId(savedYoutube))selectedMusicLink=savedYoutube}catch{}
function applyMusicVolume(player=inlineYoutubePlayer,unmute=false){
 const level=gameBgVolume*(localStream?.active?0.55:1);
 const p=$('musicPlayer');if(p){p.volume=level;p.muted=gameBgVolume===0}
 try{player?.setVolume?.(Math.round(level*100));if(level===0)player?.mute?.();else if(unmute)player?.unMute?.()}catch{}
}
function syncGameMelody(){syncAuctionAudio();applyMusicVolume()}
function musicVolumeMarkup(id){
 const external=musicSourceOpen()||musicExternalDetached||!!$('radioWidget');
 return '<div class="music-volume-control"><div class="music-volume-label"><label for="'+id+'">🔊 Müzik sesi</label><div class="music-volume-actions"><output data-music-volume-output>'+Math.round(gameBgVolume*100)+'%</output><button type="button" class="secondary" data-music-mute>'+musicMuteLabel()+'</button></div></div><input id="'+id+'" data-music-volume type="range" min="0" max="100" step="1" value="'+Math.round(gameBgVolume*100)+'" '+(external?'disabled':'')+' aria-label="Müzik ses seviyesi"><small class="music-volume-note" '+(external?'':'hidden')+'>Ayrı açılan kaynakta sesi kendi oynatıcısından ayarla.</small></div>';
}
function syncMusicVolumeControls(){
 const external=musicSourceOpen()||musicExternalDetached||!!$('radioWidget'),percent=Math.round(gameBgVolume*100);
 document.querySelectorAll('[data-music-volume]').forEach(el=>{el.value=String(percent);el.disabled=external;el.setAttribute('aria-valuetext',percent+'%')});
 document.querySelectorAll('[data-music-volume-output]').forEach(el=>el.textContent=percent+'%');
 document.querySelectorAll('.music-volume-note').forEach(el=>el.hidden=!external);document.querySelectorAll('[data-music-mute]').forEach(el=>{el.textContent=musicMuteLabel();el.disabled=external});
}
function setMusicVolume(percent){
 if(!Number.isFinite(percent))return;
 if(gameBgVolume>0&&percent===0)lastMusicVolume=gameBgVolume;
 gameBgVolume=Math.min(100,Math.max(0,percent))/100;
 try{localStorage.setItem('kahve.bgVolume',String(gameBgVolume))}catch{}
 applyMusicVolume(inlineYoutubePlayer,true);syncMusicVolumeControls();
}
function quickMusicVolume(){dialog('<h2>Müzik sesi</h2><div class="stack">'+musicVolumeMarkup('quickMusicVolume')+'<button class="primary" id="volumeDone">Tamam</button></div>');bind('volumeDone',closeDialog)}

function setGameBgMode(mode){if(!['radio','custom','off'].includes(mode))return;gameBgMode=mode;localStorage.setItem('kahve.bgMode',mode);if(mode==='off'){if(typeof tbQueue!=='undefined'){tbQueue=[];tbRepeatQueue=[]}releaseMusic();}syncGameMelody()}


function unlockEffects(){
 if(!effectsEnabled)return;
 const C=window.AudioContext||window.webkitAudioContext;if(!C)return;
 try{
  if(!effectsContext){effectsContext=new C();if(access)loadMyEffects()}
  if(effectsContext.state==='suspended')effectsContext.resume().then(syncAuctionAudio).catch(()=>{});
  if(!effectsLoad)effectsLoad=Promise.all(effectNames.map(async k=>{
   try{const res=await fetch('/game-sounds/'+k+'.wav');if(res.ok)effectBuffers.set(k,await effectsContext.decodeAudioData(await res.arrayBuffer()));if(k==='auction-tension')syncAuctionAudio()}catch{}
  }));
 }catch{}
}
document.addEventListener('pointerdown',()=>{unlockEffects();syncGameMelody()},{passive:true,capture:true});
document.addEventListener('keydown',()=>{unlockEffects();syncGameMelody()},{capture:true});
// A single loop follows the current public auction, never the individual bid turns.
function syncAuctionAudio(){
 const context=effectsContext,key=typeof sceneDealInProgress==='function'&&sceneDealInProgress(room,tab)?'':auctionAudioKey(room,tab,document.hidden,{master:effectsEnabled,...effectPrefs});
 if(auctionLoop&&(!key||key!==auctionLoopKey||context?.state!=='running')){
  try{auctionLoop.stop()}catch{}auctionLoop.disconnect();auctionLoopGain?.disconnect();auctionLoop=null;auctionLoopGain=null;auctionLoopKey='';
 }
 if(!key||auctionLoop||context?.state!=='running'||!effectBuffers.has('auction-tension'))return;
 const source=context.createBufferSource(),gain=context.createGain();
 source.buffer=effectBuffers.get('auction-tension');source.loop=true;gain.gain.value=.24;
 source.connect(gain);gain.connect(context.destination);source.start();
 auctionLoop=source;auctionLoopGain=gain;auctionLoopKey=key;
}
function duckAuctionAudio(t){
 if(!auctionLoopGain||!effectsContext)return;
 const p=auctionLoopGain.gain;p.cancelScheduledValues(t);p.setTargetAtTime(.06,t,.025);p.setTargetAtTime(.24,t+.8,.15);
}
// Document-level delegation also works on the game salon, before a table exists.
document.addEventListener('click',e=>{
 const target=e.target?.closest?.('button,a[href],summary,[role="button"],select,input[type="checkbox"],input[type="radio"]');
 if(!target||target.closest('.audio-settings')||target.disabled||target.getAttribute('aria-disabled')==='true'||target.closest('.playing-card,.tile,.tavla-checker,[data-bg-point],[data-bg-bar],[data-bg-off],[data-card],[data-ho-play],[data-batak-card],[data-ho-exchange],[data-tile]'))return;
 unlockEffects();playEffect('menu-click').catch(()=>{});
},{capture:true});
function cardWind(ctx,t,duration=.25,output=ctx.destination){
 const n=Math.ceil(ctx.sampleRate*duration),buf=ctx.createBuffer(1,n,ctx.sampleRate),samples=buf.getChannelData(0);
 for(let i=0;i<n;i++)samples[i]=(Math.random()*2-1);
 const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();
 source.buffer=buf;filter.type='bandpass';filter.Q.value=.75;filter.frequency.setValueAtTime(800,t);filter.frequency.exponentialRampToValueAtTime(2400,t+duration*.4);filter.frequency.exponentialRampToValueAtTime(430,t+duration);
 gain.gain.setValueAtTime(.001,t);gain.gain.linearRampToValueAtTime(.22,t+duration*.25);gain.gain.exponentialRampToValueAtTime(.001,t+duration);
 source.connect(filter);filter.connect(gain);gain.connect(output);source.start(t);
}
function soundTone(ctx,start,freq,duration,volume,output=ctx.destination){
 const osc=ctx.createOscillator(),gain=ctx.createGain();osc.type='sine';osc.frequency.value=freq;
 gain.gain.setValueAtTime(.001,start);gain.gain.exponentialRampToValueAtTime(volume,start+.008);gain.gain.exponentialRampToValueAtTime(.001,start+duration);
 osc.connect(gain);gain.connect(output);osc.start(start);osc.stop(start+duration+.01);
}
async function playEffect(kind,delay=0,preview=false){
 if(!effectEnabledFor(kind)||!effectsContext||document.hidden)return;
 const epoch=roomEpoch,context=effectsContext;
 if(kind==='menu-click'&&context.state==='suspended')try{await context.resume()}catch{};
 if(effectNames.includes(kind)||['auction-skip','tile-throw','card-deal','ho-bid','tile-deal','tile-slide','dice-roll','checker-slide','result-win','result-loss','bid-pass','bid-final'].includes(kind))await effectsLoad;
 if((kind!=='menu-click'&&epoch!==roomEpoch)||(!room&&kind!=='menu-click'&&!preview)||!effectEnabledFor(kind)||document.hidden||context.state!=='running')return;
 const t=context.currentTime+delay,output=effectOutput(kind,context);
 const tone=(start,freq,duration,volume)=>soundTone(context,start,freq,duration,volume,output);
 if(customEffectPlay(kind,t,context))return;
 const sample=(key,at=t,volume=.72,rate=1)=>{const buffer=effectBuffers.get(key);if(!buffer)return;const source=context.createBufferSource(),gain=context.createGain();source.buffer=buffer;source.playbackRate.value=rate;gain.gain.value=volume;source.connect(gain);gain.connect(output);source.start(at);};
 if(kind==='menu-click'){
  if(effectBuffers.has('tile-discard'))sample('tile-discard',t,.32,1.35);else tone(t,1050,.045,.065);
 }else if(kind==='tile-throw'){
  cardWind(context,t,.24,output);sample('tile-discard',t+.24,.78);
 }else if(kind==='card-discard'){
  cardWind(context,t,.25,output);sample('card-discard',t+.25,.72);
 }else if(kind==='tile-deal'){
  for(let i=0;i<12;i++)sample('tile-discard',t+i*.027,.30,.8+i%4*.11);
  for(let i=0;i<8;i++)sample('tile-draw',t+.39+i*.048,.34,1.10);
  for(let i=0;i<10;i++)sample('tile-discard',t+.82+i*.079,.48,1.14);
 }else if(kind==='dice-roll'){
  for(let i=0;i<8;i++)sample('tile-discard',t+i*.055,.46,1.10+(i%3)*.18);
 }else if(kind==='tile-slide'||kind==='checker-slide'){
  sample('tile-draw',t,.36,kind==='checker-slide'?.62:.84);
 }else if(kind==='auction-skip'){sample('tile-discard',t,.30,1.2)}
 else if(kind==='bid-pass'){sample('aaa',t,.82)}
 else if(kind==='bid-final'){sample('ooo',t,.9)}
 else if(kind==='result-win'||kind==='result-loss'){
  sample(kind==='result-win'?'oley':'aaa',t,.9);
  if(kind==='result-win')setTimeout(()=>{if(epoch!==roomEpoch||document.hidden||!effectEnabledFor(kind))return;try{const voice=window.speechSynthesis?.getVoices().find(v=>v.lang.toLowerCase().startsWith('tr'));if(window.speechSynthesis){const line=new SpeechSynthesisUtterance('Bravo, kazandın!');line.lang='tr-TR';if(voice)line.voice=voice;line.rate=1.1;line.pitch=1.1;window.speechSynthesis.speak(line)}}catch{}},Math.max(0,delay*1000+700));
 }else if(kind==='card-deal'){
  sample('card-shuffle',t,.95);
  const buffer=effectBuffers.get('card-draw');if(buffer){for(let i=0;i<HO_DEAL_BEATS;i++){const source=context.createBufferSource(),gain=context.createGain();source.buffer=buffer;gain.gain.value=.40;source.connect(gain);gain.connect(output);source.start(t+(CARD_SHUFFLE_MS+HO_DEAL_FLIGHT+i*HO_DEAL_INTERVAL)/1000);}}
 }else if(kind==='ho-bid'){
  // Ding at the illuminated bid, then the existing impact and crowd reaction.
  duckAuctionAudio(t);tone(t,1760,.31,.14);tone(t,2640,.22,.06);
  const buffer=effectBuffers.get('card-discard');
  if(buffer){const source=context.createBufferSource(),gain=context.createGain();source.buffer=buffer;source.playbackRate.value=.82;gain.gain.value=.85;source.connect(gain);gain.connect(output);source.start(t);}
  tone(t,92,.12,.16);tone(t+.045,188,.08,.06);sample('wow',t+.10,.84);
 }else if(['ho-auction','ho-ready','ho-confirm'].includes(kind)){
  const notes={'ho-auction':[440,660,880],'ho-ready':[740,1040],'ho-confirm':[620,490]}[kind];notes.forEach((hz,i)=>tone(t+i*.105,hz,.12,.11));
 }else if(effectBuffers.has(kind)){
  const source=context.createBufferSource(),gain=context.createGain();source.buffer=effectBuffers.get(kind);gain.gain.value=.65;source.connect(gain);gain.connect(output);source.start(t);
 }else if(kind==='turn'){
  tone(t,520,.075,.075);tone(t+.09,780,.10,.07);
 }else if(kind==='tick'||kind==='urgent'){
  tone(t,kind==='urgent'?1080:740,.065,kind==='urgent'?.095:.055);
 }
}
function soundUpdate(previous,next){
 if(!connected||document.hidden||!previous||previous.id!==next.id)return;
 const cues=gameSoundPlan(previous,next);
 if(effectsEnabled)cues.forEach((kind,i)=>playEffect(kind,kind.startsWith('result-')?0:kind==='bid-final'&&cues.includes('bid-pass')?1.1:i*.22).catch(()=>{}));
 if(vibrationEnabled&&cues.includes('turn')&&next.seat!==null&&next.game?.turn===next.seat&&navigator.vibrate){try{navigator.vibrate([100,60,100])}catch{}}
 const seen=new Set((previous.reactions||[]).map(x=>x.id));
 for(const r of next.reactions||[]){
  if(seen.has(r.id))continue;
  if(['🍵','☕'].includes(r.emoji)){playEffect('sip').catch(()=>{});if(tab==='table')requestAnimationFrame(()=>{if(room?.id===next.id)sceneDrink(next,r)});}
  if((r.kind==='nudge'&&(r.target===next.me||r.from===next.me))||(r.kind==='patakla'&&jokeVisuals))playEffect('bam').catch(()=>{});
 }
}
const personalEffectLabels={'menu-click':'Menü / buton tıklama','tile-draw':'Taş çekme','tile-throw':'Taş atma','card-deal':'Kâğıt dağıtma','card-discard':'Kâğıt atma','turn':'Sıra geldiğinde','finish':'El bittiğinde','result-win':'Oyun kazanıldığında','result-loss':'Oyun kaybedildiğinde','manual-1':'Özel bitiş butonu 1','manual-2':'Özel bitiş butonu 2','manual-3':'Özel bitiş butonu 3','manual-4':'Özel bitiş butonu 4'};
let myPersonalEffects=[],personalBuffers=new Map(),personalLoadSerial=0,personalPreview=null;
async function loadMyEffects(){
 const serial=++personalLoadSerial;myPersonalEffects=[];personalBuffers.clear();if(!access)return;
 try{const r=await req('effects-list',{target:'self'},false);if(serial!==personalLoadSerial)return;myPersonalEffects=r.effects;if(effectsContext){await Promise.all(r.effects.map(async x=>{try{const res=await fetch('/api/effects-audio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slot:x.slot,accessPass})});if(!res.ok)return;const buf=await effectsContext.decodeAudioData(await res.arrayBuffer());if(serial===personalLoadSerial)personalBuffers.set(x.slot,buf)}catch{}}))}if(room?.game?.phase==='done'&&tab==='table'&&serial===personalLoadSerial)render()}catch{}
}
function customEffectPlay(slot,at,ctx=effectsContext){
 const buffer=personalBuffers.get(slot);if(!buffer||!ctx||ctx.state!=='running'||!effectEnabledFor(slot))return false;
 const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;gain.gain.value=.72;source.connect(gain);gain.connect(effectOutput(slot,ctx));source.start(at??ctx.currentTime,0,Math.min(15,buffer.duration));return true;
}
function personalEndButtons(){
 const buttons=myPersonalEffects.filter(x=>x.slot.startsWith('manual-'));
 return buttons.length?'<div class="personal-end-buttons row wrap">'+buttons.map(x=>'<button class="secondary" data-personal-end="'+esc(x.slot)+'">♫ '+esc(x.label)+'</button>').join('')+'</div>':'';
}
async function personalEffectsDialog(){
 if(!access)return toast('Özel ses ayarları için giriş yap.');
 dialog('<section class="stack personal-effects"><div class="row"><h2 class="grow">Özel buton ve oyun sesleri</h2><button id="peClose" class="subtle">Kapat ×</button></div><p class="muted">Oyun sesleri müzikten bağımsızdır. Her oyuncunun kendi tercihleri vardır.</p><label for="peTarget">Oyuncu</label><select id="peTarget"><option value="self">Kendi profilim</option></select><label for="peSlot">Ses veya buton</label><select id="peSlot">'+Object.entries(personalEffectLabels).map(([k,v])=>'<option value="'+k+'">'+esc(v)+'</option>').join('')+'</select><label for="peName">Ses / buton adı</label><input id="peName" maxlength="50" placeholder="Örn. Oyun bitti!"><label for="peFile">Kısa ses dosyası (en fazla 15 sn, 2 MB)</label><input id="peFile" type="file" accept="audio/*,.mp3,.wav,.ogg,.m4a"><div class="row wrap"><button class="primary grow" id="peSave">Kaydet / değiştir</button><button class="secondary" id="pePreview">Dinle</button><button class="subtle" id="peReset">Varsayılana dön</button></div><p class="muted" id="peStatus" role="status"></p><div id="peList" class="stack"></div></section>');
 bind('peClose',()=>{personalPreview?.pause();closeDialog()});
 const target=$('peTarget'),slot=$('peSlot'),status=$('peStatus'),list=$('peList');
 let records=[];
 const show=()=>{if(!document.getElementById('peSlot'))return;const r=records.find(x=>x.slot===slot.value);$('peName').value=r?.label||personalEffectLabels[slot.value];list.innerHTML=records.map(x=>'<div class="row"><small class="grow">'+esc(personalEffectLabels[x.slot])+' · '+esc(x.label)+'</small><button class="subtle" data-pe-slot="'+esc(x.slot)+'">Seç</button></div>').join('');list.querySelectorAll('[data-pe-slot]').forEach(b=>b.onclick=()=>{slot.value=b.dataset.peSlot;show()});};
 const refresh=async()=>{try{const r=await req('effects-list',{target:target.value},false);records=r.effects;show()}catch(e){status.textContent=e.message}};
 if(access.kind==='owner'){try{const r=await req('effects-targets',{},false);if($('peTarget')===target)target.insertAdjacentHTML('beforeend',r.members.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.label)+'</option>').join(''))}catch{}}
 target.onchange=refresh;slot.onchange=show;
 $('peSave').onclick=async()=>{const f=$('peFile').files[0],label=$('peName').value.trim();if(!f||!label||f.size>2*1024*1024){status.textContent='Ses adı ve 2 MB altında kısa dosya seç.';return}const button=$('peSave');button.disabled=true;try{unlockEffects();if(!effectsContext)throw Error('Ses sistemi kullanılamıyor.');const buf=await effectsContext.decodeAudioData(await f.arrayBuffer());if(buf.duration>15)throw Error('Oyun efekti en fazla 15 saniye olabilir.');const fd=new FormData();fd.set('file',f);fd.set('label',label);fd.set('slot',slot.value);fd.set('target',target.value);const res=await fetch('/api/effects-upload',{method:'POST',headers:{'X-Kahve-Access':accessPass},body:fd});const out=await res.json();if(!res.ok)throw Error(out.error||'Kaydedilemedi.');status.textContent='Kaydedildi.';$('peFile').value='';await refresh();if(target.value==='self')await loadMyEffects()}catch(e){status.textContent=e.message}finally{button.disabled=false}};
 $('peReset').onclick=async()=>{try{await req('effects-delete',{slot:slot.value,target:target.value},false);status.textContent='Varsayılana döndü.';await refresh();if(target.value==='self')await loadMyEffects()}catch(e){status.textContent=e.message}};
 $('pePreview').onclick=async()=>{try{personalPreview?.pause();const f=$('peFile').files[0];let blob=f;if(!blob){const res=await fetch('/api/effects-audio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slot:slot.value,target:target.value,accessPass})});if(!res.ok){if(target.value==='self'&&!slot.value.startsWith('manual-')){unlockEffects();return playEffect(slot.value,0,true)}throw Error('Özel ses seçilmedi.')}blob=await res.blob()}const url=URL.createObjectURL(blob);const audio=new Audio(url);personalPreview=audio;audio.volume=.72;audio.onended=()=>URL.revokeObjectURL(url);await audio.play()}catch(e){status.textContent=e.message}};
 await refresh();
}
function audioSettings(){
 dialog(`<h2>Ses ayarları</h2><div class="stack audio-settings">
 <h3>Müzik</h3><div class="row wrap"><button id="customMusic" class="secondary grow">♫ Müzik kutusu</button><button id="stopSettingsMusic" class="subtle grow">Müziği durdur</button></div>
 ${musicVolumeMarkup('settingsMusicVolume')}
 <hr><h3>Oyun sesleri</h3><div class="row wrap"><button id="musicOnlyPreset" class="secondary grow">Sadece müzik</button><button id="diceOnlyPreset" class="secondary grow">Müzik + zar sesi</button></div>
 <label class="check-line"><input id="effectMaster" type="checkbox" ${effectsEnabled?'checked':''}> Oyun efektleri ana anahtarı</label>
 ${effectPreferences.map(([key,label])=>'<label class="check-line effect-setting"><input type="checkbox" data-effect-pref="'+key+'" '+(effectPrefs[key]?'checked':'')+'>'+label+'</label>').join('')}
 <button id="personalEffects" class="secondary">Özel buton seslerini düzenle</button>
 <hr><h3>Görünüm ve titreşim</h3>
 <label class="check-line"><input id="sceneDepth" type="checkbox" ${sceneDepth?'checked':''}> Hafif 3B masa perspektifi</label>
 <label class="check-line"><input id="jokeVisuals" type="checkbox" ${jokeVisuals?'checked':''}> Patakla şaka animasyonları</label>
 <label class="check-line"><input id="vibrationToggle" type="checkbox" ${vibrationEnabled?'checked':''}> Sıra bana gelince titreşim</label>
 <small class="muted">Ses tercihleri bu cihazda otomatik kaydedilir. Müzik ve mikrofon bağımsızdır. Müzik seçmek için Müzik kutusunu aç.</small>
 <button id="closeAudioSettings" class="primary">Tamam</button></div>`);
 const refresh=()=>{$('effectMaster').checked=effectsEnabled;dc.querySelectorAll('[data-effect-pref]').forEach(el=>{el.checked=effectPrefs[el.dataset.effectPref];el.disabled=!effectsEnabled})};
 const preset=dice=>{effectsEnabled=true;Object.assign(effectPrefs,effectPreset(dice));saveEffectSettings();refresh();toast(dice?'Yalnızca zar sesi açık.':'Tüm oyun sesleri kapalı.')};
 bind('musicOnlyPreset',()=>preset(false));bind('diceOnlyPreset',()=>preset(true));
 $('sceneDepth').onchange=e=>{sceneDepth=e.target.checked;localStorage.setItem('kahve.sceneDepth',sceneDepth?'on':'off');document.body.classList.toggle('scene-depth',sceneDepth)};
 $('jokeVisuals').onchange=e=>{jokeVisuals=e.target.checked;localStorage.setItem('kahve.jokeVisuals',jokeVisuals?'on':'off');if(!jokeVisuals)document.querySelectorAll('.patakla-effect').forEach(x=>x.remove())};
 $('vibrationToggle').onchange=e=>{vibrationEnabled=e.target.checked;localStorage.setItem('kahve.vibration',vibrationEnabled?'on':'off')};
 $('effectMaster').onchange=e=>{effectsEnabled=e.target.checked;saveEffectSettings();refresh()};
 dc.querySelectorAll('[data-effect-pref]').forEach(el=>el.onchange=()=>{effectPrefs[el.dataset.effectPref]=el.checked;saveEffectSettings()});
 bind('stopSettingsMusic',()=>{if(tableMusicMode()){tableMusicMuted=true;syncTableMusic();syncMusicVolumeControls();return}if(checkMusicDetached()){toast('Harici YouTube penceresinden müziği durdur.');return}setGameBgMode('off');musicMessage='Kapalı';syncMusicUi();toast('Müzik durduruldu.')});
 bind('personalEffects',personalEffectsDialog);bind('customMusic',musicBoxDialog);
 bind('closeAudioSettings',()=>{closeDialog();if(room)render()});refresh();
}
const CHAT_ID='000000000000000000000001';
const sessionKey=id=>'kahve.session.'+id;let urlRoom=new URLSearchParams(location.search).get('room');
const getSaved=id=>{try{return JSON.parse(localStorage.getItem(sessionKey(id))||'null')}catch{return null}};
const setSaved=()=>{if(room&&token){localStorage.setItem(sessionKey(room.id),JSON.stringify({token,name:room.memberName}));localStorage.setItem('kahve.lastRoom',room.id);localStorage.setItem('kahve.name',room.memberName)}};
const toast=msg=>{const t=$('toast');t.textContent=msg;t.style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.style.display='none',3200)};
const name=()=>access?.kind==='member'?access.label:localStorage.getItem('kahve.name')||'';
const shareURL=()=>location.origin+'/?room='+room.id;
const gameTitle=t=>t==='chat'?'Muhabbet Odası':t==='tavla'?'Tavla':t==='batak'?'Batak':t==='hoskin'?'HOŞKİN':t==='classic'?'OKEY':'101 Okey';
let accessPass=localStorage.getItem('kahve.accessPass')||'',access=null,membership=null,management=false,managementPass=localStorage.getItem('kahve.managementPass')||'',clubTitle='Kahve Zamanı';if(location.hash.startsWith('#access='))history.replaceState(null,'',location.pathname+location.search);
function setClubTitle(title){if(typeof title!=='string'||!title)return;clubTitle=title;document.title=title;document.querySelector('.brand b').textContent=title.toLocaleUpperCase('tr-TR');document.querySelectorAll('.felt-brand').forEach(el=>el.textContent=title.toLocaleUpperCase('tr-TR'))}

function dialog(html){dc.innerHTML=html;if(!dlg.open)dlg.showModal()}
function closeDialog(){if(dlg.open)dlg.close()}
function error(e){toast(e.message||'Bağlantı kurulamadı.')}
function roomDisplayKey(r){
 if(!r)return '';
 // Voice duration and heartbeat-only revisions change continually without changing any controls.
 const members=(r.members||[]).map(({voiceMs,speechMs,...m})=>m);
 return JSON.stringify([r.id,r.name,r.type,r.owner,r.me,r.seat,r.rules,r.autoBots,r.turnProposal,r.pointsProposal,r.gp,r.gpStake,r.okeyStart,r.batakHands,r.okeyHands,r.tableMusic,r.game,r.scores,r.seats,members,r.reactions,r.chat]);
}
let persistedSessionKey='',hoBidRenderPending=false;
async function req(act,extra={},apply=true,signal){
 const epoch=roomEpoch,payload={room:room?.id,token,accessPass,managementPass,pacedBots:true,...extra};
 let res=await fetch('/api/'+act,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal}),out=await res.json();
 if(!res.ok)throw Object.assign(new Error(out.error||'İşlem tamamlanamadı.'),{status:res.status});
 if(epoch!==roomEpoch||signal?.aborted)return out;
 if(out.clubName&&out.clubName!==clubTitle)setClubTitle(out.clubName);
 if(out.managementPass){managementPass=out.managementPass;localStorage.setItem('kahve.managementPass',managementPass)}
 if(typeof out.management==='boolean')management=out.management;
 if(out.accessPass){accessPass=out.accessPass;localStorage.setItem('kahve.accessPass',accessPass)}
 if(out.token)token=out.token;
 if(out.room&&apply&&(!room||room.id!==out.room.id||out.room.revision>=room.revision)){
  const changed=!connected||roomDisplayKey(room)!==roomDisplayKey(out.room);
  soundUpdate(room,out.room);room=out.room;connected=true;if(Number.isFinite(room.serverNow))tableClockOffset=Date.now()-room.serverNow;syncGameMelody();syncTableMusic();
  const saveKey=room.id+':'+token+':'+room.memberName;if(saveKey!==persistedSessionKey){setSaved();persistedSessionKey=saveKey}
  if(act==='state'&&(sceneDealInProgress(room,tab)||sceneOkeyIntroInProgress(room,tab))){hoBidRenderPending=hoBidRenderPending||changed;}else if(act==='state'&&hoBidKey(room)&&$('hoBidValue')?.dataset.bidKey===hoBidKey(room)&&document.activeElement?.closest('#hoBidForm')){hoBidRenderPending=hoBidRenderPending||changed;}else if(changed||act!=='state'||hoBidRenderPending){hoBidRenderPending=false;render()}syncVoice();
 }
 return out;
}
async function doAction(act,extra={}){
 if(busy)return;busy=true;pollAbort?.abort();
 const pressed=document.activeElement;
 if(pressed instanceof HTMLElement)pressed.classList.add('action-pressed');
 document.body.classList.add('action-pending');
 app.setAttribute('aria-busy','true');
 try{await req(act,extra);if(act==='start')window.scrollTo({top:0,behavior:'instant'});return true}
 catch(e){error(e)}
 finally{busy=false;pressed?.classList?.remove('action-pressed');document.body.classList.remove('action-pending');app.removeAttribute('aria-busy')}
}
const hoModes=[['solo','Tekli'],['teams','Eşli'],['three','3’lü']];
function hoModeLabel(mode){return hoModes.find(x=>x[0]===mode)?.[1]||'3’lü'}
function hoModeButtons(){return hoModes.map(([mode,label])=>'<button type="button" class="secondary ho-mode-choice" data-ho-mode="'+mode+'">'+label+'</button>').join('')}
function home(){document.body.classList.remove('gaming','chat-room-active');if(!access){gate();return}clearInterval(lobbyTimer);room=null;syncTableMusic();syncGameMelody();document.querySelector('nav.bottom')?.remove();let last=localStorage.getItem('kahve.lastRoom');app.innerHTML=`<section class="hero salon-hero"><div class="eyebrow">Dost meclisi</div><h1>Oyun Salonu</h1><strong class="gp-pill" id="salonGP">GP: —</strong><p class="muted">Bir masaya otur, seyirci ol veya sohbete katıl.</p></section><h3 class="new-heading">Yeni masa aç</h3><p id="lobbyLimit" class="muted salon-limit"></p><div class="game-menu-grid">
<button class="game-choice" data-create="tavla"><span class="game-icon"><span class="dice-choice">⚄ ⚂</span></span><span><strong>Tavla</strong><small>İki oyuncu · Arkadaş veya robot</small></span><span class="chev">›</span></button>
<button class="game-choice" data-create="batak"><span class="game-icon"><span class="card-mini"><span>♠</span><span>♥</span></span></span><span><strong>Batak</strong><small>İhaleli · Dört oyuncu</small></span><span class="chev">›</span></button>
<button class="game-choice" data-create="okey"><span class="game-icon"><span class="card-mini tiles"><span>10</span><span>11</span><span>12</span></span></span><span><strong>101 Okey</strong><small>Seri ve çift açmalı · Dört oyuncu</small></span><span class="chev">›</span></button>
<button class="game-choice" data-create="classic"><span class="game-icon"><span class="card-mini tiles"><span>7</span><span>8</span><span>9</span></span></span><span><strong>OKEY</strong><small>14 taş · Seri veya yedi çift bitiş</small></span><span class="chev">›</span></button>
<div class="ho-home-menu"><button class="game-choice" data-create="hoskin" aria-expanded="false" aria-controls="hoHomeModes"><span class="game-icon"><span class="card-mini"><span>A♠</span><span>10♥</span></span></span><span><strong>HOŞKİN</strong><small>Tekli, Eşli ve 3’lü</small></span><span class="chev">›</span></button><div id="hoHomeModes" class="ho-mode-list" hidden>${hoModeButtons()}</div></div>
</div><section class="panel stack"><div class="row"><h2>Açık masalar</h2><span class="salon-count" id="lobbyCount">– / 4</span></div><div id="lobbyList" class="stack"><p class="muted">Masalar getiriliyor…</p></div><button class="subtle wide" id="refreshLobby">Yenile</button></section><section class="panel chat-lobby stack"><div class="row"><div class="grow"><h2>Muhabbet Odası</h2><p class="muted">Oyun yok, sadece sesli ve yazılı sohbet.</p></div><span class="chat-lobby-icon" aria-hidden="true">☕</span></div><div class="row"><span class="muted" id="chatCount">Katılımcılar yükleniyor…</span><button class="primary" id="joinChat">Sohbete gir</button></div></section><section class="panel announcement-home row"><div class="grow"><h2>Duyurular</h2><p class="muted" id="announcementPreview">Kulüpten haberler</p></div><button class="secondary" id="announcementHome">Görüntüle</button></section><section class="panel stack"><h3>Arkadaşının masasına katıl</h3><form id="joinForm" class="stack"><label for="inviteInput">Davet bağlantısı veya oda kodu</label><input id="inviteInput" placeholder="Bağlantıyı buraya yapıştır" required><button class="primary wide">Masaya git</button></form></section>
${last&&getSaved(last)?'<button class="secondary wide" id="resumeLast">Son masaya dön</button>':''}<p class="footer">Yalnız yetkili üyeler · İnternet üzerinden oyun · Canlı sesli sohbet</p>${access.kind==='member'?'<p class="muted">Üye: '+esc(access.label)+'</p><button class="subtle wide" id="memberLogout">Oturumu kapat</button><button class="subtle wide" id="managementLogin">Üye yöneticisi girişi</button>':'<p class="muted">Platform sahibi olarak giriş yaptın.</p>'}`;
document.querySelectorAll('[data-create]').forEach(b=>b.onclick=()=>{if(b.dataset.create==='hoskin'){const list=$('hoHomeModes');list.hidden=!list.hidden;b.setAttribute('aria-expanded',String(!list.hidden));}else createDialog(b.dataset.create)});document.querySelectorAll('#hoHomeModes [data-ho-mode]').forEach(b=>b.onclick=()=>createDialog('hoskin',b.dataset.hoMode));$('joinForm').onsubmit=e=>{e.preventDefault();const val=$('inviteInput').value.trim();let id=val;try{id=new URL(val).searchParams.get('room')||val}catch{}if(!/^[a-f0-9]{24}$/i.test(id))return toast('Geçerli davet bağlantısını gir.');joinPrompt(id.toLowerCase())};if($('resumeLast'))$('resumeLast').onclick=()=>joinPrompt(last,true);bind('memberLogout',logoutMember);bind('managementLogin',()=>management?adminPanel():managementLogin());bind('joinChat',()=>joinPrompt(CHAT_ID,true,'spectator'));bind('announcementHome',announcementsDialog);updateAnnouncementPreview();bind('refreshLobby',refreshLobby);refreshLobby();lobbyTimer=setInterval(refreshLobby,8000);
}
async function refreshLobby(){if(!access||room||lobbyBusy||!$('lobbyList'))return;lobbyBusy=true;const epoch=roomEpoch;try{let out=await req('lobby',{},false);if(room||!access||epoch!==roomEpoch||!$('lobbyList'))return;const {tables,limit,activeCount,chatRoom}=out;if($('salonGP'))$('salonGP').textContent='GP: '+formatGP(out.gp);if(chatRoom&&$('chatCount')){$('chatCount').textContent=chatRoom.count+' / '+chatRoom.limit+' kişi';$('joinChat').disabled=chatRoom.count>=chatRoom.limit&&!getSaved(CHAT_ID);}$('lobbyCount').textContent=activeCount+' / '+limit;const full=activeCount>=limit;$('lobbyLimit').textContent=full?'Dört masa da kullanımda. Boşalan masaya katılabilir veya seyirci olabilirsin.':'Aynı anda en fazla '+limit+' masa açılabilir.';document.querySelectorAll('[data-create],#hoHomeModes [data-ho-mode]').forEach(b=>b.disabled=full);
 $('lobbyList').innerHTML=tables.length?tables.map(t=>{let n=t.players.filter(Boolean).length,phase=t.phase==='waiting'?'Oyuncu bekliyor':t.phase==='done'?'El tamamlandı':'Oyun sürüyor';return '<article class="lobby-table"><div class="row"><strong>'+esc(t.name)+'</strong><span class="lobby-game">'+gameTitle(t.type)+(t.type==='hoskin'?' · '+hoModeLabel(t.mode):'')+'</span></div><div class="muted">'+phase+' · '+n+'/'+t.players.length+' oyuncu · '+t.spectators+' seyirci</div><div class="lobby-seats">'+t.players.map(p=>'<div><b>'+esc(p?.name||'Boş koltuk')+'</b><small>'+ (p?esc(p.score)+' puan':'')+'</small></div>').join('')+'</div><div class="row"><button class="secondary grow" data-lobby-join="'+t.id+'" data-role="player" '+(n===t.players.length?'disabled':'')+'>Oyuncu ol</button><button class="primary grow" data-lobby-join="'+t.id+'" data-role="spectator">Seyret</button></div></article>'}).join(''):'<p class="muted">Henüz açık masa yok. İlk masayı sen aç.</p>';
 document.querySelectorAll('[data-lobby-join]').forEach(b=>b.onclick=()=>joinPrompt(b.dataset.lobbyJoin,false,b.dataset.role));
 }catch(e){if(epoch!==roomEpoch||room)return;if(e.status===403){await lockAccess(e.message);return}if($('lobbyList'))$('lobbyList').innerHTML='<p class="muted">Masalar getirilemedi. Yenile düğmesine dokun.</p>'}finally{lobbyBusy=false}}
function createDialog(type,hoMode='three'){if(!hoModes.some(x=>x[0]===hoMode))hoMode='three';dialog(`<h2> ${gameTitle(type)}${type==='hoskin'?' · '+hoModeLabel(hoMode):''} masası aç</h2><form class="stack" id="createForm"><label for="myName">Adın</label><input id="myName" required maxlength="32" value="${esc(name())}" placeholder="Adın" ${access.kind==='member'?'readonly':''}><label for="tableName">Masa adı</label><input id="tableName" maxlength="40" placeholder="Örn. Dost meclisi">${type==='tavla'?'<label for="tavlaMode">Oyun biçimi</label><select id="tavlaMode"><option value="normal">Normal Tavla</option><option value="timed">Süreli Tavla</option></select><label for="tavlaSeconds">Hamle süresi</label><select id="tavlaSeconds" disabled><option value="10">10 saniye</option><option value="20">20 saniye</option><option value="30" selected>30 saniye</option><option value="60">60 saniye</option><option value="120">120 saniye</option></select>':type==='hoskin'?hoSettings(hoMode):'<label for="gameTeams">Oyun biçimi</label><select id="gameTeams"><option value="solo">Tekli</option><option value="teams">Eşli (karşılıklı koltuklar)</option></select>'}${type==='okey'?'<label for="okey101Mode">Açma biçimi</label><select id="okey101Mode"><option value="normal">Normal 101</option><option value="escalating">Katlamalı 101</option></select>':type==='classic'?'<label class="check-line"><input id="indicatorMode" type="checkbox"> Göstergeli Okey</label><label class="check-line"><input id="coloredMode" type="checkbox"> Renkli Okey · Katlamalı</label>':''}${['okey','batak'].includes(type)?choiceTabs('createHands','Maç uzunluğu',[9,11],9,type==='okey'?' oyun':' el'):''}<button class="primary">Masayı oluştur</button><button type="button" class="subtle" id="cancelDialog">Vazgeç</button><div id="formError" class="error"></div></form>`);$('cancelDialog').onclick=closeDialog;bindChoiceTabs();if(type==='tavla')$('tavlaMode').onchange=()=>{$('tavlaSeconds').disabled=$('tavlaMode').value!=='timed'};$('createForm').onsubmit=async e=>{e.preventDefault();let b=e.submitter;b.disabled=true;try{await req('create',{type,name:$('myName').value,title:$('tableName').value,rules:type==='hoskin'?{mode:hoMode,target:+$('hoTarget').value,noTrick:$('hoNoTrick').checked}:{teams:$('gameTeams')?.value==='teams',indicator:!!$('indicatorMode')?.checked,colored:!!$('coloredMode')?.checked,escalating:$('okey101Mode')?.value==='escalating',hands:Number($('createHands')?.value??9),timed:$('tavlaMode')?.value==='timed',seconds:+($('tavlaSeconds')?.value||30)}});afterJoin()}catch(e){$('formError').textContent=e.message;b.disabled=false}}}
function joinPrompt(id,attempt=false,role='player'){const saved=getSaved(id),isTalk=id===CHAT_ID||id.startsWith('ffffca');if((attempt||id===urlRoom)&&saved){token=saved.token;req('state',{room:id,token}).then(afterJoin).catch(()=>{token='';localStorage.removeItem(sessionKey(id));joinPrompt(id,false,role)});if(attempt||id===urlRoom){if(id===urlRoom)history.replaceState(null,'','/?room='+id);return}}
 dialog(`<h2>${isTalk?'Muhabbet Odasına katıl':'Masaya katıl'}</h2><form id="joinDialog" class="stack"><label for="guestName">Adın</label><input id="guestName" required maxlength="32" value="${esc(name())}" placeholder="Adın" ${access.kind==='member'?'readonly':''}>${isTalk?'<p class="muted">Mikrofonunu istediğin zaman açabilir veya yazılı sohbet edebilirsin.</p>':`<label for="guestRole">Katılım şekli</label><select id="guestRole"><option value="player" ${role==='player'?'selected':''}>Oyuncu (boş koltuk varsa)</option><option value="spectator" ${role==='spectator'?'selected':''}>Seyirci</option></select>`}<button class="primary">${isTalk?'Sohbete katıl':'Masaya katıl'}</button><button type="button" class="subtle" id="cancelDialog">Vazgeç</button><div id="formError" class="error"></div></form>`);$('cancelDialog').onclick=()=>{closeDialog();history.replaceState(null,'','/');home()};$('joinDialog').onsubmit=async e=>{e.preventDefault();let b=e.submitter;b.disabled=true;try{token=saved?.token||'';await req('join',{room:id,name:$('guestName').value,role:isTalk?'spectator':$('guestRole').value});afterJoin()}catch(e){$('formError').textContent=e.message;b.disabled=false}};
}
function afterJoin(){botPreference=room.game?room.autoBots:true;clearInterval(lobbyTimer);closeDialog();history.replaceState(null,'','/?room='+room.id);tab=room.type==='chat'?'chat':'table';render();window.scrollTo({top:0,behavior:'instant'});clearInterval(pollTimer);pollTimer=setInterval(poll,750)}
async function poll(){
 if(!room||pollBusy||busy)return;pollBusy=true;
 const epoch=roomEpoch,controller=new AbortController();pollAbort=controller;
 try{await req('state',{},true,controller.signal);if(!controller.signal.aborted)connected=true}
 catch(e){if(controller.signal.aborted||e.name==='AbortError'||epoch!==roomEpoch)return;if(e.status===403){await lockAccess(e.message);return}if(e.status===401){await resetRoom();toast('Odaya yeniden katıl.');return}if(e.status===409&&e.message.startsWith('Dört masa')){await resetRoom();toast(e.message);return}if(connected){connected=false;render()}}
 finally{if(pollAbort===controller)pollAbort=null;pollBusy=false}
}
function statusText(){let g=room.game;if(!g)return room.seats.every(x=>x?.online)?'Oyuncular hazır':'Arkadaşlar bekleniyor';if(g.phase==='done')return 'El tamamlandı';if(g.type==='tavla')return '';let n=g.turn===room.seat?'SIRA SENDE':room.seats[g.turn]?.name||'Boş koltuk';if(g.type==='batak'||g.type==='hoskin'){return g.phase==='prebid'?'Hesaplama · '+g.calcReady.filter(Boolean).length+'/'+g.calcReady.length+' hazır':g.phase==='meld'?'Beyan · '+n:g.phase==='bid'?'İhale · '+n:g.phase==='bid-confirm'?'İhale onayı · '+n:g.phase==='start-confirm'?'BAŞLA onayları bekleniyor':g.phase==='trump'?'Koz seçimi · '+n:'Sıra: '+n}return (g.step==='draw'?'Taş çekme · ':'Taş atma · ')+n}
// Table chrome: keep all game actions on the table, and social controls in side panels.
let tableMenuOpen=false,tableGamesOpen=false,tableHoModesOpen=false,tablePanel=null,tableTarget=null,tableUiRoom=null,tableScoreOpen=false,tableMenuScroll=0;
function tableTargetMember(){return room?.seats?.find(m=>m?.id===tableTarget&&m.online&&!m.bot&&m.id!==room.me)||null}
function tableShell(draft){
 const target=tableTargetMember(),chosen=room.seats.find(m=>m?.id===tableTarget),title=chosen?chosen.name:'Masa';
 return `<div class="table-shell" data-game="${esc(room.type)}" data-phase="${esc(room.game?.phase||'waiting')}"><div class="table-title"><strong>${esc(clubTitle.toLocaleUpperCase('tr-TR'))}</strong>${!connected?'<span class="connection">Bağlantı aranıyor…</span>':''}</div>
 <aside class="table-rail table-left"><button class="rail-key" id="gameMenuToggle" aria-controls="gameMenuPanel" aria-expanded="${tableMenuOpen}"><span>☰</span>Menü</button><div id="gameMenuPanel" class="table-flyout menu-flyout" ${tableMenuOpen?'':'hidden'}><div class="flyout-head"><strong>Menü</strong><button class="subtle" id="gameMenuClose" aria-label="Menüyü kapat">×</button></div><small class="menu-room">${esc(room.name)}</small><strong class="gp-pill">GP: ${formatGP(room.gp)}</strong><div class="menu-buttons"><button id="tableGamesToggle" class="secondary" aria-expanded="${tableGamesOpen}" aria-controls="tableGamesList">Oyunlar <span aria-hidden="true">${tableGamesOpen?'−':'+'}</span></button><div id="tableGamesList" class="table-game-list" ${tableGamesOpen?'':'hidden'}>${['classic','okey','batak','hoskin','tavla'].map(type=>type==='hoskin'?'<button class="secondary" id="tableHoToggle" aria-expanded="'+tableHoModesOpen+'" aria-controls="tableHoModes">HOŞKİN '+(tableHoModesOpen?'−':'+')+'</button><div id="tableHoModes" class="ho-mode-list" '+(tableHoModesOpen?'':'hidden')+'>'+hoModeButtons()+'</div>':'<button class="secondary" data-table-game="'+type+'">'+esc(gameTitle(type))+'</button>').join('')}</div><button id="tableMusicBox" class="secondary">♫ Müzik kutusu</button><button id="tableSharedMusic" class="secondary">♫ Masa müziği</button><button id="tableSelfMusic" class="secondary">🎧 Self müziğim</button><small id="tableMusicMenuStatus" class="muted"></small><button type="button" class="secondary" data-table-listen>${tableListenLabel()}</button><button id="tablePersonalEffects" class="secondary">Özel oyun sesleri</button><button id="tableMusicToggle" class="secondary">Müzik aç</button><button id="tableMusicVolume" class="secondary">🔊 Müzik sesi</button><button id="tableMusicControl" class="secondary" ${$('musicMini').hidden?'hidden':''}>Müzik çalar</button><button id="invite" class="secondary">Davet et</button><button id="tablePeople" class="secondary">Katılımcılar</button><button id="tableClub" class="secondary">Profil ve ayarlar</button></div><div id="tableMenuExtras" class="stack"></div><button id="tableSalon" class="secondary wide">‹ Salona dön</button></div></aside>
 <section class="table-surface" id="tableSurface">${tableView()}</section>
 <aside class="table-rail table-right"><button class="rail-key" id="tableEmojiOpen" aria-controls="gameRightPanel" aria-expanded="${tablePanel==='emoji'}"><span>☺</span>Emoji</button><button class="rail-key" id="tableChatOpen" aria-controls="gameRightPanel" aria-expanded="${tablePanel==='chat'}"><span>✉</span>Mesaj</button><div id="gameRightPanel" class="table-flyout right-flyout" ${tablePanel?'':'hidden'}><div class="flyout-head"><strong>${esc(title)}</strong><button class="subtle" id="tablePanelClose" aria-label="Bölümü kapat">×</button></div><div class="row right-tabs"><button id="rightEmojiTab" class="${tablePanel==='emoji'?'primary':'secondary'}">☺ Emoji</button><button id="rightChatTab" class="${tablePanel==='chat'?'primary':'secondary'}">✉ Mesaj</button>${tableTarget?'<button id="clearTableTarget" class="subtle" aria-label="Tüm masaya dön">Tümü</button>':''}</div>
 <div id="tableEmojiContent" ${tablePanel==='emoji'?'':'hidden'}><div class="table-emojis">${reactions.map(([emoji,label])=>`<button type="button" class="secondary" data-table-emoji="${esc(emoji)}" title="${esc(label)}" aria-label="${esc(label)}">${esc(emoji)}</button>`).join('')}</div><button id="tableJokes" class="secondary wide">Şakalar ve tebrikler</button></div>
 <section id="tableChatContent" class="stack" ${tablePanel==='chat'?'':'hidden'}><small class="muted">${target?'@'+esc(target.name)+' kişisine hitaben · mesaj masadaki herkese görünür':'Masa sohbeti · herkese açık'}</small><div class="chat-list" id="chatList">${room.chat.length?room.chat.map(chatMessage).join(''):'<p class="muted">İlk mesajı sen yaz.</p>'}</div><form id="chatForm" class="row"><input id="chatInput" maxlength="${target?Math.max(1,498-target.name.length):500}" placeholder="Mesaj yaz…" value="${esc(draft)}"><button class="primary">Gönder</button></form></section></div></aside></div>`;
}
function bindTableShell(){
 const menu=$('gameMenuPanel'),extras=$('tableMenuExtras'),surface=$('tableSurface'),meta=surface.querySelector('.game-meta');
 // Move existing controls so there is still exactly one instance and their original handlers work.
 if(['classic','okey','batak','hoskin'].includes(room.type)){const settings=surface.querySelector('.turn-settings');if(settings)extras.append(settings);else extras.insertAdjacentHTML('beforeend',turnSettings(room.owner===room.me));}
 if(meta){const effects=meta.querySelector('#gameSound');if(effects)extras.append(effects);const emoji=meta.querySelector('#reactionOpen');if(emoji)emoji.remove();const salon=meta.querySelector('#tavlaSalon');if(salon)salon.remove();if(meta.textContent.trim())extras.append(meta);else meta.remove()}
 const voice=surface.querySelector('.voicepanel');if(voice)extras.prepend(voice);
 const scorePanels=Array.from(surface.querySelectorAll(':scope > section.panel'));
 if(scorePanels.length){const details=document.createElement('details');details.className='table-score';details.open=tableScoreOpen;const summary=document.createElement('summary');summary.textContent='Puan durumu';details.append(summary,...scorePanels);details.ontoggle=()=>{if(details.isConnected)tableScoreOpen=details.open};extras.append(details)}
 const rules=surface.querySelector('#rules');if(rules)extras.append(rules);
 // The hand and sorting controls are one unit; the local profile sits under its edge.
 const rack=surface.querySelector('.rack-frame'),sort=surface.querySelector('.rack-toolbar'),hand=surface.querySelector('.okey-hand');
 if(rack&&sort)rack.append(sort);
 const ownSeat=surface.querySelector('.okey-station-right .compact-own');
 if(ownSeat&&hand){const edge=document.createElement('div');edge.className='table-own-edge';edge.append(ownSeat);hand.append(edge)}
 const piles=surface.querySelector('.okey-pile-board'),feltWrap=surface.querySelector('.okey-board:not(.okey-lobby) .felt-wrap');
 if(piles&&feltWrap){
  feltWrap.classList.add('table-perimeter');piles.classList.add('table-corner-piles');
  for(const place of ['across','left','next']){const seat=piles.querySelector('.okey-station-'+place+' .compact-seat');if(seat){seat.classList.add('perimeter-'+place);feltWrap.append(seat)}}
  if(!hand){const seat=piles.querySelector('.okey-station-right .compact-seat');if(seat){seat.classList.add('perimeter-own');feltWrap.append(seat)}}
 }
 menu.scrollTop=tableMenuScroll;menu.onscroll=()=>{tableMenuScroll=menu.scrollTop};
 const showMenu=open=>{tableMenuOpen=open;menu.hidden=!open;$('gameMenuToggle').setAttribute('aria-expanded',String(open));if(open&&tablePanel){tablePanel=null;tableTarget=null;render()}};
 const showRight=(kind,target=null)=>{tableMenuOpen=false;tablePanel=kind;tableTarget=target;render()};
 bind('gameMenuToggle',()=>showMenu(!tableMenuOpen));bind('tableGamesToggle',()=>{tableGamesOpen=!tableGamesOpen;const btn=$('tableGamesToggle');btn.setAttribute('aria-expanded',String(tableGamesOpen));btn.querySelector('span').textContent=tableGamesOpen?'−':'+';$('tableGamesList').hidden=!tableGamesOpen;});document.querySelectorAll('[data-table-game]').forEach(b=>b.onclick=()=>returnToSalon(b.dataset.tableGame));bind('tableHoToggle',()=>{tableHoModesOpen=!tableHoModesOpen;$('tableHoModes').hidden=!tableHoModesOpen;$('tableHoToggle').setAttribute('aria-expanded',String(tableHoModesOpen));$('tableHoToggle').textContent='HOŞKİN '+(tableHoModesOpen?'−':'+')});document.querySelectorAll('#tableHoModes [data-ho-mode]').forEach(b=>b.onclick=()=>returnToSalon('hoskin',b.dataset.hoMode));bind('gameMenuClose',()=>showMenu(false));
 bind('tableEmojiOpen',()=>showRight(tablePanel==='emoji'&&!tableTarget?null:'emoji'));
 bind('tableChatOpen',()=>showRight(tablePanel==='chat'&&!tableTarget?null:'chat'));
 bind('tablePanelClose',()=>showRight(null));bind('rightEmojiTab',()=>showRight('emoji',tableTarget));bind('rightChatTab',()=>showRight('chat',tableTarget));bind('clearTableTarget',()=>showRight(tablePanel));
 document.querySelectorAll('[data-table-emoji]').forEach(b=>b.onclick=async()=>{const target=tableTargetMember();if(await doAction('react',{emoji:b.dataset.tableEmoji,...(target?{target:target.id}:{})})){tablePanel=null;tableTarget=null;render()}});
 bind('tableJokes',()=>reactionDialog(tableTarget));
 bind('tableMusicBox',()=>{showMenu(false);musicBoxDialog()});bind('tableSharedMusic',()=>{showMenu(false);chooseMusicMode('table')});bind('tableSelfMusic',()=>{showMenu(false);chooseMusicMode('self')});updateTableMusicUI();bind('tablePersonalEffects',()=>{showMenu(false);personalEffectsDialog()});bind('tableMusicToggle',()=>{showMenu(false);toggleMusic()});bind('tableMusicControl',()=>{showMenu(false);$('musicMini').click()});bind('tableMusicVolume',()=>{showMenu(false);quickMusicVolume()});
 bind('tablePeople',()=>{tableMenuOpen=false;tab='people';render()});bind('tableClub',()=>{showMenu(false);clubMenu()});bind('tableSalon',returnToSalon);
 syncMusicUi();
}
let hoScrollKey='',hoScrollOffsets={};
function hoRememberScroll(g){const key=room.id+':'+(g?.round??0);if(key!==hoScrollKey){hoScrollKey=key;hoScrollOffsets={};return}document.querySelectorAll('.ho-direct-hand [data-suit-group] .suit-cards').forEach(el=>hoScrollOffsets[el.closest('[data-suit-group]').dataset.suitGroup]=el.scrollLeft)}
function hoRestoreScroll(){document.querySelectorAll('.ho-direct-hand [data-suit-group] .suit-cards').forEach(el=>{el.scrollLeft=hoScrollOffsets[el.closest('[data-suit-group]').dataset.suitGroup]||0})}
function render(){if(!room)return;if(pileDrag?.ghost&&pileDrawKey(room,pileDrag.kind)===pileDrag.key){pileRenderPending=true;return}if(pileDrag){pileDrag.ghost?.remove();pileDrag.el.classList.remove('drag-origin');pileDrag=null;pileRenderPending=false}if(batakDrag&&tab==='table'&&batakCanSwipe(room.game,batakDrag.c)&&batakDrag.key===batakTapKey(room.game,batakDrag.c)){batakRenderPending=true;return}batakRenderPending=false;clearBatakDrag();if(room.type==='hoskin')hoRememberScroll(room.game);syncLandscapeLayout();syncGameMelody();document.body.classList.toggle('gaming',room.type!=='chat'&&tab==='table');let g=room.game, focus=document.activeElement,keepChat=focus?.id==='chatInput',draft=$('chatInput')?.value??'',scroll=$('chatList')?.scrollTop??0, oldChatHeight=$('chatList')?.scrollHeight??0;const key=g?room.id+'-'+g.round+'-'+g.actions+'-'+g.phase:room.id+'-lobby';if(lastAction!==key){selected=[];groups=[];lastOkeyTap=null;bgSelected=null;bgLastTap=null;if(bgDrag?.ghost)bgDrag.ghost.remove();bgDrag=null;lastAction=key;if(g?.type==='batak'&&dlg.open&&$('batakFan')&&g.soundEvents?.at(-1)?.automatic&&g.soundEvents.at(-1).seat===room.seat)closeDialog()}
const isChat=room.type==='chat',isTable=!isChat&&tab==='table';document.body.classList.toggle('chat-room-active',isChat);if(tableUiRoom!==room.id){tableMenuOpen=false;tableGamesOpen=false;tablePanel=null;tableTarget=null;tableScoreOpen=false;tableMenuScroll=0;tableUiRoom=room.id}app.innerHTML=isTable?tableShell(draft):`<div class="room-top row"><div class="grow"><h1>${esc(room.name)}</h1>${isChat?'<div class="muted">'+room.members.filter(m=>m.online).length+' kişi sohbette</div>':''}${!connected?'<div class="connection">◌ Bağlantı aranıyor…</div>':''}</div><button id="invite" class="primary">Davet et</button></div>${isChat?chatRoomView(draft):tab==='table'?tableView():tab==='people'?peopleView():chatView(draft)}`;
let nav=document.querySelector('nav.bottom');if(isChat){nav?.remove()}else{if(!nav){nav=document.createElement('nav');nav.className='bottom';document.body.append(nav)}nav.hidden=isTable;const navKey='game:'+tab;if(nav.dataset.layoutKey!==navKey){nav.dataset.layoutKey=navKey;nav.innerHTML=[['table','♣','Masa'],['people','♟','Katılımcılar'],['chat','☏','Sohbet'],['salon','▦','Salon']].map(([id,icon,label])=>`<button data-tab="${id}" class="${tab===id?'active':''}"><span>${icon}</span>${label}</button>`).join('');nav.querySelectorAll('button').forEach(b=>b.onclick=()=>{if(b.dataset.tab==='salon'){returnToSalon();return}tab=b.dataset.tab;render()});}}
if(isTable)bindTableShell();if(room.type==='hoskin')hoRestoreScroll();$('invite').onclick=inviteDialog;bindRoom();bindSeatReactions();applySceneMotion(room,tab);hoScheduleCollection();hoMaybeExchangeDialog();openBatakFanBindings();if(dlg.open&&$('batakFan'))openBatakSuit(+$('batakFan').dataset.fanSuit);updateClocks();if(keepChat&&$('chatInput')&&!$('tableChatContent')?.hidden){$('chatInput').focus();$('chatInput').setSelectionRange(draft.length,draft.length)}if($('chatList'))$('chatList').scrollTop=oldChatHeight-scroll<150?$('chatList').scrollHeight:scroll;
}
function faceMarkup(rank,suit){
 const royal=['K','Q','J','JOKER'].includes(rank);
 let art;
 if(royal){art='<span class="court-figure court-'+rank.toLowerCase()+'" aria-hidden="true"></span>'+(rank==='JOKER'?'':'<span class="court-suit court-suit-top" aria-hidden="true">'+suit+'</span><span class="court-suit court-suit-bottom" aria-hidden="true">'+suit+'</span>');
 }else{
  const ace=rank==='A';
  art='<span class="card-pips'+(ace?'':' single-pip-card')+'"><i class="pip-x50 pip-y50">'+suit+(ace?'':'\uFE0E')+'</i></span>';
 }
 const number=/^(?:[2-9]|10)$/.test(rank),corner=rank+(number?'':'<small>'+suit+'</small>'),indexClass=number?' number-index':'';
 return '<span class="card-index'+indexClass+'">'+corner+'</span><span class="card-art">'+art+'</span><span class="card-index reverse'+indexClass+'">'+corner+'</span>';
}
function card(c,click=false,disabled=false){let rank=['2','3','4','5','6','7','8','9','10','J','Q','K','A'][c%13],suit=['♠','♥','♦','♣'][Math.floor(c/13)];return '<button type="button" class="playing-card '+(suit==='♥'||suit==='♦'?'red':'')+'" '+(click?'data-card="'+c+'"':'')+' '+(disabled?'disabled':'')+' aria-label="'+rank+' '+suit+'">'+faceMarkup(rank,suit)+'</button>'}
const isOkeyGame=g=>!!g&&['okey','classic'].includes(g.type);
let manualRack=null,manualRackKey='',rackDrag=null,suppressTileClick=0,rackUndo=null;
let rackMode=localStorage.getItem('kahve.rackMode')||'sets',rackCache=new Map(),winCache=null,lastOkeyTap=null;
if(!['sets','pairs','balance'].includes(rackMode))rackMode='sets';
function rackOptions(g){return [['sets','Seri diz'],['pairs','Çift diz']]}
function activeRackMode(g){return rackOptions(g).some(([mode])=>mode===rackMode)?rackMode:'sets'}
function okeyWorkable(c,g){return okeyIsWorkable(c,g)}
function tile(c,g,click=false,extra=''){
 let color=Math.floor(c/13)%4,rank=c%13+1,wild=c<104&&color===g.indicatorColor&&rank===(g.indicatorRank===13?1:g.indicatorRank+1),fake=c>=104;
 if(fake){color=g.indicatorColor;rank=g.indicatorRank===13?1:g.indicatorRank+1}
 const faceDown=wild, colorName=['Kırmızı','Mavi','Siyah','Altın sarısı'][color];
 const label=faceDown?'Okey, ters kapalı':(wild?'Okey, ':fake?'Sahte okey, ':'')+colorName+' '+rank;
 const borrowed=click&&g.fromDiscard&&c===g.takenTile,workable=click&&okeyWorkable(c,g);
 const face=okeyTileFace(rank,wild,fake,faceDown);
 return `<button type="button" class="tile ${['red','blue','black','yellow'][color]} ${wild?'wild':''} ${fake?'fake':''} ${faceDown?'okey-face-down':''} ${click&&selected.includes(c)?'selected':''}  ${borrowed?'borrowed-tile':''} ${workable?'workable-tile':''} ${extra}" ${click?'data-select="'+c+'" aria-pressed="'+selected.includes(c)+'"':'tabindex="-1"'} aria-label="${label}${borrowed?', soldan alınan taş':''}${workable?', işler taş':''}" title="${label}${workable?' · Masadaki pere işlenebilir':''}">${face}</button>`
}
function okeyTileFace(rank,wild,fake,faceDown){
 if(faceDown)return '<span class="okey-back-face" aria-hidden="true"></span>';
 if(fake)return '<span class="fake-front"><span class="false-okey-mark" aria-hidden="true">♊︎</span><small class="tile-mark fake-label" aria-hidden="true">OK</small></span><span class="fake-back"><svg class="false-helmet" viewBox="0 0 48 48" aria-hidden="true"><path d="M22 15Q5 5 18 2Q32 1 31 15L35 19 34 31 28 42 13 40 11 27 15 16Z" fill="#000" stroke="#b98d00" stroke-width="2"/><path d="M22 15Q16 4 5 10Q10 0 23 2Q35 4 32 16Z" fill="#E60000" stroke="#a10000"/><path d="M13 22L34 18 33 27 15 30Z" fill="#FFD700"/><path d="M17 24L30 21 30 24 17 27Z" fill="#000"/><path d="M30 31L27 39 16 38" fill="none" stroke="#FFD700" stroke-width="2"/></svg><small class="fake-back-label" aria-hidden="true">SAHTE</small></span>';
 return '<span class="tile-number">'+rank+'</span><small class="tile-mark" aria-hidden="true">♥'+(wild?'★':'')+'</small>';
}
function rackPlan(g,mode=activeRackMode(g)){
 const h=g.hand.filter(c=>!groups.flat().includes(c)),key=[g.type,g.indicatorRank,g.indicatorColor,mode,[...h].sort((a,b)=>a-b).join(',')].join(':');
 if(rackCache.has(key))return rackCache.get(key);
 const value=arrangeOkey(h,g,mode==='balance'?'sets':mode);if(rackCache.size>=6)rackCache.delete(rackCache.keys().next().value);rackCache.set(key,value);return value;
}
function classicWins(g){
 const key=[g.indicatorRank,g.indicatorColor,[...g.hand].sort((a,b)=>a-b).join(',')].join(':');
 if(winCache?.key===key)return winCache.value;
 const value=classicDiscardOptions(g.hand,g);winCache={key,value};return value;
}
function changeRackMode(mode){
 if(!isOkeyGame(room.game)||!rackOptions(room.game).some(([m])=>m===mode)||busy)return;
 rememberRack();manualRack=null;manualRackKey='';rackMode=mode;localStorage.setItem('kahve.rackMode',mode);selected=[];groups=[];lastOkeyTap=null;render();
}
function okeyRack(g){
 const plan=rackPlan(g),width=g.type==='classic'?10:13,auto=okeyRackLayout(plan,width,activeRackMode(g)==='balance');
 const key=room.id+':'+g.round+':'+g.type;
 if(manualRackKey!==key){manualRack=null;manualRackKey=key}
 if(manualRack){
  const available=new Set(plan.cards||g.hand.filter(c=>!groups.flat().includes(c)));
  manualRack=manualRack.map(c=>available.has(c)?c:null);
  for(const c of available){if(!manualRack.includes(c)){const n=manualRack.indexOf(null);if(n>=0)manualRack[n]=c;else manualRack.push(c)}}
 }
 const slots=manualRack?manualRack.map(c=>c===null?null:{card:c}):auto;
 const cells=slots.map((cell,i)=>cell?tile(cell.card,g,true,cell.group!==undefined?('rack-group '+(cell.group%2?'rack-group-alt':'')+(cell.start?' group-first':'')+(cell.end?' group-last':'')):'').replace('data-select=','data-rack-slot="'+i+'" data-select='):'<span class="rack-slot" data-rack-slot="'+i+'" aria-hidden="true"></span>');
 return '<div class="rack-frame"><div class="rack-emblem"><img src="/icon-192.png" alt=""> <b>'+esc(clubTitle)+'</b></div><div class="okey-rack '+(g.type==='classic'?'classic-rack':'')+'" aria-label="İki sıralı, boş yuvalara taş sürükleyebileceğin geniş ıstaka">'+cells.join('')+'</div></div>';
}
function rememberRack(){rackUndo={room:room.id,round:room.game.round,hand:[...room.game.hand].sort((a,b)=>a-b).join(','),slots:manualRack?[...manualRack]:null,mode:rackMode};}
function undoRack(){const g=room.game;if(g.turn===room.seat&&g.fromDiscard)return play({kind:'return'});if(groups.length||selected.length){groups=[];selected=[];render();return}if(rackUndo&&rackUndo.room===room.id&&rackUndo.round===g.round&&rackUndo.hand===[...g.hand].sort((a,b)=>a-b).join(',')){manualRack=rackUndo.slots;manualRackKey=room.id+':'+g.round+':'+g.type;rackMode=rackUndo.mode;localStorage.setItem('kahve.rackMode',rackMode);rackUndo=null;render();}else toast('Geri alınacak dizme işlemi yok.');}
function rackSortBar(g){
 const plan=rackPlan(g),active=activeRackMode(g);
 return '<div class="rack-toolbar"><div class="rack-sort" aria-label="Otomatik taş dizme">'+rackOptions(g).map(([mode,label])=>'<button type="button" class="secondary '+(active===mode?'sort-active':'')+'" data-rack-mode="'+mode+'" aria-pressed="'+(active===mode)+'">'+label+'</button>').join('')+'<button type="button" class="secondary" id="undoRack">Geri al</button>'+'</div><span class="rack-total">'+(g.type==='classic'&&active!=='pairs'?plan.count+' taş dizildi':active==='pairs'?plan.groups.length+' çift':'Seri toplamı: '+plan.value)+'</span></div>';
}
function pileFace(c,g,showWorkable=true){
 if(c===undefined||c===null)return '<span class="pile-empty">—</span>';
 const t=okeyTile(c,g),cname=['red','blue','black','yellow'][t.color],faceDown=t.wild,works=showWorkable&&okeyWorkable(c,g);
 const label=faceDown?'Okey, ters kapalı':['Kırmızı','Mavi','Siyah','Altın sarısı'][t.color]+' '+t.rank+(t.wild?', okey':t.falseJoker?', sahte okey':'')+(works?', işler taş':'');
 return '<span class="pile-face '+cname+(faceDown?' okey-face-down':'')+(t.falseJoker?' fake':'')+(works?' workable-tile':'')+'" role="img" aria-label="'+label+'">'+okeyTileFace(t.rank,t.wild,t.falseJoker,faceDown)+'</span>';
}
function okeyPiles(g,me){
 const base=me??0,playing=me!==null&&g.phase!=='done',your=playing&&g.turn===me,draw=your&&g.step==='draw',classic=g.type==='classic';
 const prev=(base+3)%4,next=(base+1)%4,across=(base+2)%4;
 const top=i=>g.discard[i]?.at(-1);
 const left=top(prev);
 const canDiscard=your&&g.step==='discard'&&selected.length===1&&!groups.length&&(g.type==='classic'||!g.fromDiscard);
 const player=i=>esc(room.seats?.[i]?.name||'Oyuncu');
 const station=(i,place,caption,action=null,enabled=false)=>{
  // Only the actual top of the remaining stack is visible; never show a removed tile as history.
  const current=top(i),depth=g.discard[i]?.length??0;
  const label=caption+' · '+player(i)+(depth?' · '+depth+' taş':' · Boş yuva'),face=pileFace(current,g);
  const content='<span class="pile-stack open-stack '+(classic?'classic-discard-square':'')+'" data-pile-depth="'+depth+'">'+face+'</span><b class="pile-caption visually-hidden">'+caption+'</b>';
  const pile=action?'<button type="button" class="pile-control '+place+'-pile" data-discard-seat="'+i+'" data-pile="'+action+'" '+(!enabled?'disabled':'')+' aria-label="'+label+', çift dokun">'+content+'</button>':'<div class="pile-control public-pile '+place+'-pile" data-discard-seat="'+i+'" aria-label="'+label+'">'+content+'</div>';
  const nameplate=compactSeatMarkup(room,g,i,me!==null&&i===me);
  return '<div class="okey-station okey-station-'+place+'">'+nameplate+pile+'</div>';
 };
 const leftLabel='Soldan al';
 const stock='<button type="button" class="pile-control stock-pile" data-pile="stock" '+(!draw?'disabled':'')+' aria-label="Kapalı taştan çift dokunarak çek"><span class="pile-stack closed-stack"><span class="tile-back"><img src="/icon-192.png" alt=""></span></span><b>Ortadan çek</b><small>'+g.stockCount+' taş</small></button>';
 return '<div class="okey-pile-board'+(classic?' classic-corner-piles':'')+'" aria-label="Dört oyuncunun attığı son taşlar">'+
 station(across,'across','Karşı')+station(prev,'left',me===null?'Soldaki':leftLabel,me===null?null:'left',draw&&left!==undefined&&left!==null)+'<div class="okey-center-stock">'+stock+'<div class="indicator-line"><span>Gösterge</span>'+pileFace(g.indicator,g)+'</div></div>'+station(next,'next','Sağdaki')+station(base,'right',me===null?'Alt koltuk':'Taş at',me===null?null:'discard',canDiscard)+
 '</div>';
}
// Four persistent table zones show every group, not just the last few played.
function okeyMeldBoard(g,me){
 const base=me??0,order=[(base+2)%4,(base+1)%4,(base+3)%4,base],your=g.phase==='play'&&g.turn===me&&g.step==='discard'&&g.opened[me];
 const max=Math.max(0,...(g.openingValues||[]).filter(Number.isFinite));
 return '<section class="okey-open-table" aria-label="Dört oyuncunun açtığı taşlar"><div class="okey-open-heading"><strong>'+ (g.rules?.escalating?'KATLAMALI 101':'101 OKEY')+'</strong><span>'+(g.rules?.escalating?'En yüksek açılış: '+(max||'—'):'Açma sınırı: 101')+'</span></div><div class="okey-four-zones">'+order.map(i=>{
  const open=g.opened[i],value=g.openingValues?.[i],penalty=g.discardPenalties?.[i]||0;
  const rows=g.melds.map((m,index)=>({...m,index})).filter(m=>m.seat===i);
  const content=rows.map(m=>{
   const can=your&&selected.length===1&&okeyMeldExtension(m,selected[0],g);
   const tiles=m.cards.map(c=>pileFace(c,g,false)).join('');
   return '<button type="button" class="okey-table-group '+(can?'can-extend':'')+'" '+(can?'data-extend="'+m.index+'"':'disabled')+' aria-label="'+esc(room.seats[i]?.name||'Oyuncu')+' · '+(m.pair?'Çift':'Grup')+' '+(m.index+1)+(can?' · Seçili taşı işle':'')+'">'+tiles+'</button>';
  }).join('');
  return '<div class="okey-open-zone '+(i===me?'own-zone':'')+'" data-open-seat="'+i+'"><div class="okey-zone-title"><b>'+esc(room.seats[i]?.name||'Boş')+(i===me?' (Sen)':'')+'</b><span class="'+(open?'zone-opened':'')+'">'+(open==='pairs'?'Çift açtı':open?(value??'')+' açtı':'Henüz açmadı')+'</span></div><div class="okey-zone-grid">'+(content||'<span class="zone-placeholder">Taş açılmadı</span>')+'</div>'+(penalty?'<div class="okey-penalty">+'+penalty+' ceza</div>':'')+'</div>';
 }).join('')+'</div></section>';
}
function okeyTap(key,windowMs=420){
 const at=performance.now(),full=[room.id,room.game.round,room.game.actions,room.game.phase,key].join(':');
 if(okeyTapIsDouble(lastOkeyTap,full,at,windowMs)){lastOkeyTap=null;return true}
 lastOkeyTap={key:full,at};return false;
}
function handleTileTap(c){
 playEffect('tile-draw').catch(()=>{});
 const g=room.game;if(!isOkeyGame(g)||!g.hand.includes(c)||busy)return;
 const double=okeyTap('tile-'+c);
 if(double){
  if(g.turn!==room.seat||g.step!=='discard'){toast('Taş atmak için sıranı ve taş atma aşamasını bekle.');return}
  if(g.fromDiscard&&c===g.takenTile)return play({kind:'return'});
  if(groups.length){toast('Önce hazırladığın grupları aç veya geri al.');return}
  if(g.type==='okey'&&g.fromDiscard){toast('Soldan aldığın taşı açarken kullan veya geri ver.');return}
  return play({kind:'discard',card:c});
 }
 selected=selected.includes(c)?selected.filter(x=>x!==c):[...selected,c];render();
}
let pileDrag=null,pileRenderPending=false;
function pileDrawKey(r,kind){
 const g=r?.game;
 if(!g||!['classic','okey'].includes(g.type)||r.seat===null||g.phase!=='play'||g.turn!==r.seat||g.step!=='draw')return '';
 if(kind==='left'&&!g.discard?.[(r.seat+3)%4]?.length)return '';
 if(kind==='stock'&&g.stockCount<=0)return '';
 if(!['left','stock'].includes(kind))return '';
 return [r.id,g.round,g.actions,kind].join(':');
}
function bindPilePointer(b){
 const kind=b.dataset.pile;
 b.onpointerdown=e=>{
  const key=pileDrawKey(room,kind);
  if(!key||b.disabled||busy||e.button!==0||e.isPrimary===false)return;
  pileDrag={key,kind,el:b,pid:e.pointerId,x:e.clientX,y:e.clientY,ghost:null};
  try{b.setPointerCapture(e.pointerId)}catch{}
 };
 b.onpointermove=e=>{
  const d=pileDrag;if(!d||d.el!==b||d.pid!==e.pointerId)return;
  if(!d.ghost&&Math.hypot(e.clientX-d.x,e.clientY-d.y)>8){
   const face=b.querySelector('.pile-face,.tile-back');if(!face)return;
   d.ghost=face.cloneNode(true);const box=face.getBoundingClientRect();
   d.ghost.classList.add('rack-drag-ghost','pile-drag-ghost');d.ghost.style.width=box.width+'px';d.ghost.style.height=box.height+'px';d.ghost.setAttribute('aria-hidden','true');
   b.classList.add('drag-origin');document.body.append(d.ghost);playEffect('tile-slide').catch(()=>{});
  }
  if(d.ghost){d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';if(e.cancelable)e.preventDefault()}
 };
 const finish=async(e,cancel=false)=>{
  const d=pileDrag;
  if(!d||d.el!==b||d.pid!==e.pointerId){if(!cancel&&e.button===0&&!b.disabled&&!['stock','left'].includes(kind))handlePileTap(kind,b);return}
  pileDrag=null;const pending=pileRenderPending;pileRenderPending=false;
  if(!d.ghost){if(!cancel&&pileDrawKey(room,kind)===d.key)handlePileTap(kind,b);else if(pending)render();return}
  d.ghost.remove();b.classList.remove('drag-origin');lastOkeyTap=null;suppressTileClick=performance.now()+400;
  const dest=document.elementFromPoint(e.clientX,e.clientY),rack=dest?.closest('.rack-frame');
  if(cancel||!rack||busy||pileDrawKey(room,kind)!==d.key){if(pending)render();return}
  const slot=dest.closest('.okey-rack [data-rack-slot]'),slots=[...rack.querySelectorAll('[data-rack-slot]')].map(el=>el.dataset.select===undefined?null:Number(el.dataset.select));
  const id=room.id,round=room.game.round,old=[...room.game.hand];
  if(!await play({kind:'draw',source:kind==='left'?'discard':'stock'})){if(pending)render();return}
  // Place the newly revealed stone in the requested slot, not a guessed stock value.
  if(room?.id!==id||room.game?.round!==round||!slot)return;
  const c=room.game.hand.find(x=>!old.includes(x)),to=Number(slot.dataset.rackSlot);
  if(c===undefined||!Number.isInteger(to)||to<0||to>=slots.length)return;
  if(slots[to]!==null){const empty=slots.indexOf(null);if(empty<0)return;slots[empty]=slots[to]}
  slots[to]=c;manualRack=slots;manualRackKey=room.id+':'+room.game.round+':'+room.game.type;selected=[];render();
 };
 b.onpointerup=e=>finish(e);
 b.onpointercancel=e=>finish(e,true);
 b.onlostpointercapture=e=>{if(pileDrag?.el===b&&pileDrag.pid===e.pointerId)finish(e,true)};
 b.onclick=e=>{if(e.detail===0&&!b.disabled)handlePileTap(kind,b)};
}
function handlePileTap(kind,element=null){
 const g=room.game;if(!isOkeyGame(g)||g.turn!==room.seat||busy)return;
 if(!okeyTap('pile-'+kind,700)){element?.classList.add('pile-armed');if(element)setTimeout(()=>element.classList.remove('pile-armed'),700);return}
 element?.classList.remove('pile-armed');element?.classList.add('pile-pending');if(element)setTimeout(()=>element.classList.remove('pile-pending'),1000);
 if(kind==='stock'&&g.step==='draw')return play({kind:'draw',source:'stock'});
 if(kind==='left'&&g.step==='draw'&&g.discard[(room.seat+3)%4]?.length)return play({kind:'draw',source:'discard'});
 if(kind==='return'&&g.fromDiscard)return play({kind:'return'});
 if(kind==='discard'&&g.step==='discard'&&selected.length===1&&!groups.length&&(g.type==='classic'||!g.fromDiscard))return play({kind:'discard',card:selected[0]});
}

function compactSeatMarkup(room,g,index,own=false){
 const m=room.seats?.[index],turn=!!g&&!['done','prebid'].includes(g.phase)&&g.turn===index;
 const name=m?.name||'Boş';
 const nudged=(room.reactions||[]).some(r=>r.target===m?.id&&r.kind==='nudge');
 return '<div class="compact-seat '+(own?'compact-own ':'')+(turn?'compact-turn ':'')+(batakTrickWinner(g)===index?'trick-winner ':'')+(nudged?'nudged-seat':'')+'" data-scene-seat="'+index+'" aria-label="'+esc(name+(turn?' · Sıra burada':''))+'"><b class="seat-name" title="'+esc(name)+'"'+seatReactionAttrs(room,m)+'>'+esc(seatInitials(m?.name))+'</b>'+(g?.type==='batak'?batakSeatBadge(room,g,index):'')+(turn?'<span class="compact-turn-label">'+(own?'SIRA SENDE':'SIRADA')+'</span>':'')+(g?'<span class="seat-times" data-seat-clock="'+index+'"></span>':'')+(room.rules?.teams?'<span class="team-badge team-'+index%2+'">T'+(index%2+1)+'</span>':'')+'<small class="seat-score">'+(room.scores?.[index]??(room.type==='classic'?32:0))+'</small>'+(Number.isFinite(m?.gp)?'<small class="seat-gp">GP '+m.gp.toLocaleString('tr-TR')+'</small>':'')+(g&&g.type!=='batak'&&Number.isInteger(g.counts?.[index])?'<span class="compact-count">'+g.counts[index]+'</span>':'')+(g?.type==='batak'?'':batakSeatBadge(room,g,index))+(g?.type==='hoskin'&&['prebid','start-confirm'].includes(g.phase)?'<span class="ho-ready-status '+((g.phase==='prebid'?g.calcReady:g.startReady)?.[index]?'is-ready':'')+'">'+((g.phase==='prebid'?g.calcReady:g.startReady)?.[index]?'✓ HAZIR':'BEKLİYOR')+'</span>':'')+'</div>';
}
// Two initials use Turkish uppercase and first/last names. Numbered robots stay distinct.
function seatInitials(name){
 const words=String(name||'').trim().match(/[\p{L}\p{N}]+/gu)||[];
 if(!words.length)return '—';
 const parts=words.length>1?[words[0],words.at(-1)]:[words[0]];
 return parts.map(word=>/^\p{N}+$/u.test(word)?word.slice(0,2):Array.from(word)[0].toLocaleUpperCase('tr-TR')+'.').join('');
}
function seatReactionAttrs(r,m){return r.seat!==null&&m?.id&&m.online&&m.id!==r.me?' data-seat-reaction="'+esc(m.id)+'" role="button" tabindex="0" aria-label="'+esc(m.name+' için emoji veya mesaj gönder')+'"':''}
function batakTrickWinner(g){
 if(g?.type!=='batak'||g.trick?.length||g.lastTrick?.length!==4)return null;
 if(Number.isInteger(g.lastTrickWinner))return g.lastTrickWinner;
 const lead=Math.floor(g.lastTrick[0].card/13);
 const power=c=>(Math.floor(c/13)===g.trump?100:Math.floor(c/13)===lead?50:0)+c%13;
 return g.lastTrick.reduce((a,b)=>power(b.card)>power(a.card)?b:a).seat;
}
function batakSeatBadge(room,g,index){
 if(!['batak','hoskin'].includes(g?.type))return '';
 const status=g.passed?.[index]?'TAMAM':g.bidStatus?.[index]==='pass'?'PAS':'';
 const statusMarkup=status?'<span class="auction-seat-status">'+status+'</span>':'';
 // The server's accepted highest bidder is the only illuminated profile.
 if(['bid','bid-confirm','start-confirm','trump','bury-take','bury-select','ready','meld'].includes(g.phase)&&g.bidder===index&&Number.isInteger(g.bid)&&g.bid>=5){
  const bid=g.bid,label=g.type==='hoskin'&&g.auctionConfirmed||g.phase==='trump'?'İhaleyi aldı: '+bid:'En yüksek teklif: '+bid;
  return '<strong class="batak-bid-leader" role="img" aria-label="'+label+'" title="'+label+'"><svg class="bid-number" viewBox="0 0 138 62" aria-hidden="true" focusable="false"><text class="bid-gold-base" x="69" y="51" text-anchor="middle">'+bid+'</text><text class="bid-led-outline" x="69" y="51" text-anchor="middle">'+bid+'</text></svg></strong>'+((g.phase==='bid')?statusMarkup:'');
 }
 if(g.phase==='bid'||g.phase==='bid-confirm')return '<span class="auction-seat-offer" aria-label="Son teklif: '+(g.bids?.[index]>0?g.bids[index]:'yok')+'">'+(g.bids?.[index]>0?g.bids[index]:'—')+'</span>'+statusMarkup;
 const done=g.phase==='done';
 const n=g.won?.[index];if(!Number.isInteger(n))return '';
 const bidder=g.bidder,team=room.rules?.teams===true;
 const failed=done&&Number.isInteger(bidder)&&(g.type==='hoskin'?index===bidder&&g.delta?.[index]<0:team?index%2===bidder%2&&g.won[bidder]+g.won[(bidder+2)%4]<g.bid:index===bidder&&n<g.bid);
 return '<span class="batak-el-count">'+n+' el</span>'+(failed?'<strong class="batak-sunk">BATTI</strong>':done&&g.type==='hoskin'&&index===bidder?'<strong class="ho-saved">KURTARDI</strong>':'');
}
function batakWonPile(g,index){
 const n=g?.type==='batak'?g.won?.[index]||0:0;
 if(!n)return '';
 return '<div class="batak-won-pile" data-batak-pile-seat="'+index+'" aria-label="'+n+' el toplandı"><span class="batak-pile-stack" aria-hidden="true">'+Array.from({length:n*4},(_,i)=>'<i class="batak-pile-card" style="--pile-offset:'+i+'"></i>').join('')+'</span></div>';
}
function batakTrickMarkup(g,seats){
 const winner=batakTrickWinner(g),cards=g.trick||[];
 return '<div class="batak-trick" aria-label="Masaya atılan kâğıtlar">'+cards.map(x=>'<div data-trick-seat="'+x.seat+'" class="batak-trick-card" aria-label="'+esc(seats[x.seat]?.name||'Oyuncu')+'">'+card(x.card)+'</div>').join('')+'</div>'+(winner!==null?'<strong class="batak-winner-note">'+esc(seats[winner]?.name||'Oyuncu')+' eli aldı</strong>':'');
}
function hoLivePoints(g,index){
 const meld=g.meldPoints?.[index]??0,card=g.cardPoints?.[index]??0,won=g.won?.[index]??0;
 const pending=g.rules?.noTrick!==false&&won===0&&meld>0;
 return {meld,card,won,pending,total:meld+card,earned:card+(pending?0:meld)};
}
// Illuminate the player whose turn is coming BEFORE the card is accepted.
function hoFlashState(g,index,now=Date.now()){
 const reveal=g?.trickRevealUntil||0;
 if(g?.lastTrickWinner===index&&reveal&&now>=reveal-120&&now<reveal+1000)return 'ho-flash-collect';
 if(g?.phase==='play'&&g.turn===index&&now>=reveal)return 'ho-flash-turn';
 return '';
}
function hoCurrentLead(g,now=Date.now()){
 const current=g?.trick||[],cards=current.length?current:now<(g?.trickRevealUntil||0)?g.lastTrick||[]:[];
 return cards.length?Math.floor(cards[0].card/5)%4:null;
}
function hoLeadText(g,now=Date.now()){
 const suit=hoCurrentLead(g,now);
 return suit===null?'RENK BEKLENİYOR':['♠ MAÇA','♥ KUPA','♦ KARO','♣ SİNEK'][suit];
}
function hoSeatPanel(room,g,index,own=false){
 if(!g||!['play','done'].includes(g.phase))return compactSeatMarkup(room,g,index,own);
 const p=hoLivePoints(g,index),done=g.phase==='done',points=done?(g.delta?.[index]??p.earned):p.total;
 const m=room.seats[index],name=m?.name||'Boş',turn=!done&&g.turn===index;
 const layers=Array.from({length:Math.min(8,p.won*room.seats.length)},()=>'<i class="ho-pile-card" aria-hidden="true"></i>').join('');
 const profile='<div class="ho-simple-profile '+(turn?'ho-active-seat ':'')+hoFlashState(g,index)+'" data-scene-seat="'+index+'" aria-label="'+esc(name+(turn?' · Sıra burada':''))+'"><b class="seat-name" title="'+esc(name)+'"'+seatReactionAttrs(room,m)+'>'+esc(seatInitials(m?.name))+'</b>'+(Number.isFinite(m?.gp)?'<small class="seat-gp">GP '+formatGP(m.gp)+'</small>':'')+'</div>';
 return '<div class="ho-seat-panel ho-simple-seat '+(own?'ho-own-panel':'')+'">'+profile+'<div class="ho-won-pile ho-score-pile '+(p.won?'has-cards':'')+(points<0?' ho-negative':'')+'" data-ho-pile-seat="'+index+'" aria-label="'+esc(name)+' · '+points+' puan"><span class="ho-pile-stack" aria-hidden="true">'+layers+'</span><strong class="ho-pile-points">'+points+'</strong></div></div>';
}
function hoTrickNote(g,seats){return '';}
function hoTrickMarkup(g,seats){
 if(!['play','done'].includes(g.phase))return '';
 const current=g.trick||[],reveal=!current.length&&g.lastTrick?.length&&Date.now()<(g.trickRevealUntil||0),cards=current.length?current:reveal?g.lastTrick:[];
 return '<div id="hoTrickArea" class="ho-trick-area'+(reveal?' ho-revealing':'')+'">'+(cards.length?'<div class="trick">'+cards.map(x=>'<div class="trick-cell '+(reveal&&x.seat===g.lastTrickWinner?'ho-winning-card':'')+'" data-trick-seat="'+x.seat+'" aria-label="'+esc(seats[x.seat]?.name||'Oyuncu')+'">'+hoCard(x.card)+'</div>').join('')+'</div>':'')+(reveal||!cards.length?hoTrickNote(g,seats):'')+'</div>';
}
// The reveal timer does not require a server poll. When the three cards have
// been shown, animate them to the already credited winner's actual pile.
let hoCollectTimer=null;
function hoScheduleCollection(){
 clearTimeout(hoCollectTimer);const g=room?.game,area=$('hoTrickArea');
 if(g?.type!=='hoskin'||!area?.classList.contains('ho-revealing')||!g.lastTrick?.length)return;
 const id=room.id,actions=g.actions,delay=Math.max(0,(g.trickRevealUntil||0)-Date.now());
 hoCollectTimer=setTimeout(()=>{
  if(room?.id!==id||room.game?.actions!==actions||tab!=='table')return;
  const current=$('hoTrickArea'),pile=document.querySelector('[data-ho-pile-seat="'+g.lastTrickWinner+'"] .ho-pile-stack');
  if(!current)return;
  if(pile&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.hidden){
   const target=pile.getBoundingClientRect();
   current.querySelectorAll('.playing-card').forEach((card,i)=>{
    const box=card.getBoundingClientRect();if(!box.width||!target.width)return;
    const ghost=card.cloneNode(true);ghost.setAttribute('aria-hidden','true');ghost.removeAttribute('data-card');ghost.classList.add('scene-flying');
    Object.assign(ghost.style,{left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px',margin:'0',minWidth:'0',minHeight:'0',maxWidth:'none',maxHeight:'none'});
    document.body.append(ghost);
    const dx=target.left+target.width/2-box.left-box.width/2,dy=target.top+target.height/2-box.top-box.height/2;
    ghost.animate?.([{transform:'translate(0,0) scale(1)',opacity:1},{transform:'translate('+dx+'px,'+dy+'px) scale(.3) rotate(9deg)',opacity:.35}],{duration:360,delay:i*45,easing:'ease-in',fill:'both'});
    setTimeout(()=>ghost.remove(),620);
   });
  }
  current.classList.remove('ho-revealing');current.innerHTML=hoTrickNote(g,room.seats);updateSeatCountdowns();const lead=$('hoLeadSuit');if(lead)lead.textContent=hoLeadText(g);
  playEffect('card-draw').catch(()=>{});
  // The accepted legal moves were already delivered, but input was disabled
  // during the reveal. Re-enable immediately, even when no new poll revision arrives.
  if(g.phase==='play'&&g.turn===room.seat){
   document.querySelectorAll('[data-ho-play]').forEach(b=>{b.disabled=!g.legal.includes(+b.dataset.hoPlay)});
   const fan=$('batakFan');if(dlg.open&&fan)openBatakSuit(+fan.dataset.fanSuit);
  }
  const stack=pile?.closest('.ho-won-pile');if(stack){stack.classList.add('ho-pile-collected');setTimeout(()=>stack.classList.remove('ho-pile-collected'),700)}
 },delay);
}
function landscapeSeats(room,g){
 if(room.type==='hoskin'){
  const base=room.seat??0,n=room.seats.length,offsets=n===3?[2,1]:[3,2,1];
  if(g&&['play','done'].includes(g.phase)){
   const seat=(offset,pos)=>'<div class="ho-edge ho-edge-'+pos+'">'+hoSeatPanel(room,g,(base+offset)%n,offset===0&&room.seat!==null)+'</div>';
   return {top:'<div class="ho-perimeter">'+seat(n-1,'left')+(n===4?seat(2,'top'):'')+seat(1,'right')+'</div>',bottom:seat(0,'bottom')};
  }
  return {top:'<div class="landscape-opponents '+(n===3?'ho-three':'ho-four')+'">'+offsets.map(offset=>hoSeatPanel(room,g,(base+offset)%n)).join('')+'</div>',bottom:'<div class="landscape-self">'+hoSeatPanel(room,g,base,room.seat!==null)+'</div>'};
 }

 const own=room.seat,base=own??0,order=['classic','okey','batak'].includes(g?.type||room.type)?[3,2,1]:[1,2,3],others=own===null?[0,...order]:order.map(i=>(base+i)%4);
 if(['batak','okey','classic'].includes(g?.type||room.type)){
  const batak=(g?.type||room.type)==='batak';
  const place=(offset,position)=>'<div class="'+(batak?'batak':'okey')+'-seat-'+position+'">'+compactSeatMarkup(room,g,(base+offset)%4,own!==null&&offset===0)+(batak?batakWonPile(g,(base+offset)%4):'')+(batak&&position==='left'&&g?batakTrumpMarkup(g):'')+'</div>';
  return {top:'<div class="landscape-opponents">'+place(3,'left')+place(2,'across')+place(1,'right')+'</div>',bottom:'<div class="landscape-self">'+place(0,'bottom')+'</div>'};
 }
 return {top:'<div class="landscape-opponents">'+others.map(i=>compactSeatMarkup(room,g,i)).join('')+'</div>',bottom:own===null?'':'<div class="landscape-self">'+compactSeatMarkup(room,g,own,true)+'</div>'};
}
function syncLandscapeLayout(){
 const horizontal=window.innerWidth>window.innerHeight;
 const compact=window.innerHeight<=700||window.matchMedia('(pointer: coarse)').matches;
 document.body.classList.toggle('game-landscape',horizontal&&compact);
}
function batakTrumpMarkup(g){
 const names=['Maça','Kupa','Karo','Sinek'],symbols=['♠','♥','♦','♣'];
 const chosen=Number.isInteger(g.trump)&&g.trump>=0&&g.trump<4;
 return '<div class="batak-trump-side"><strong class="batak-trump-badge '+(chosen&&[1,2].includes(g.trump)?'red-trump':'')+'" aria-label="'+(chosen?'Koz '+names[g.trump]:'Koz henüz seçilmedi')+'">'+(chosen?symbols[g.trump]+' KOZ: '+names[g.trump].toLocaleUpperCase('tr-TR'):'KOZ SEÇİLMEDİ')+'</strong></div>';
}
function batakLeadMarkup(g){
 const source=g.trick?.length?g.trick:g.lastTrick;
 if(!source?.length)return '<div class="batak-lead-suit" aria-live="polite">İlk kâğıt bekleniyor</div>';
 const suit=Math.floor(source[0].card/13),names=['MAÇA','KUPA','KARO','SİNEK'],symbols=['♠','♥','♦','♣'];
 return '<div class="batak-lead-suit '+([1,2].includes(suit)?'red-lead':'')+'" aria-live="polite" aria-label="Oynanan renk: '+names[suit]+'">'+symbols[suit]+' '+names[suit]+'</div>';
}
let bgSelected=null,bgLastTap=null,bgDrag=null,bgIgnoreClickUntil=0,bgLastQuick=null;
function tavlaDicePosition(g,i){
 // Stable until the next accepted roll; each die settles independently on its half.
 const seq=g?.soundEvents?.filter(e=>e.kind==='roll').at(-1)?.seq??g?.actions??0;
 const seed=(seq*37+(g?.round||0)*13+i*29)%101;
 return {x:(i===0?19:62)+seed%19,y:34+(seed*11)%33,angle:(seed%25)-12};
}
function tavlaView(){
 const g=room.game,me=room.seat,base=me??0,other=1-base,own=room.owner===room.me,your=!!g&&g.turn===me&&g.phase==='play';
 const top=Array.from({length:12},(_,i)=>base===0?12+i:11-i);
 const bottom=Array.from({length:12},(_,i)=>base===0?11-i:12+i);
 const startBoard=Array(24).fill(0);for(const [i,n] of [[23,2],[12,5],[7,3],[5,5]]){startBoard[i]=n;startBoard[23-i]=-n}
 const moves=g?.legal||[],targets=moves.filter(m=>m.from===bgSelected);
 const pieces=(n)=>Array.from({length:Math.min(5,Math.abs(n))},(_,i)=>'<span class="tavla-checker '+(n>0?'ivory':'espresso')+'">'+(Math.abs(n)>5&&i===4?'<b>'+Math.abs(n)+'</b>':'')+'</span>').join('');
 const point=(i,side,pos)=>{const n=(g?.board||startBoard)[i],from=your&&moves.some(m=>m.from===i),to=your&&targets.some(m=>m.to===i);return '<button type="button" data-bg-point="'+i+'" aria-label="'+(i+1)+'. hane, '+Math.abs(n)+' pul" class="tavla-point '+side+' '+(pos%2?'dark-point':'light-point')+(from?' bg-source':'')+(to?' bg-target':'')+(bgSelected===i?' bg-selected':'')+'"><span class="tavla-tip"></span><span class="tavla-stack">'+pieces(n)+'</span></button>'};
 const half=(row,side)=>'<div class="tavla-half">'+row.map((i,pos)=>point(i,side,pos)).join('')+'</div>';
 const bar=(p)=>'<button type="button" class="tavla-bar-pile '+(your&&p===me&&moves.some(m=>m.from===-1)?'bg-source':'')+(p===me&&bgSelected===-1?' bg-selected':'')+'" '+(p===me?'data-bg-bar':'disabled')+' aria-label="Kırık pullar: '+(g?.bar[p]||0)+'">'+pieces((p===0?1:-1)*(g?.bar[p]||0))+'<small>'+ (g?.bar[p]||0)+'</small></button>';
 const dice=g?.dice||[];const showDice=dice.map((n,i)=>{const pos=tavlaDicePosition(g,i);return '<span class="tavla-die die-'+n+' die-x-'+pos.x+' die-y-'+pos.y+' die-angle-'+(pos.angle+12)+'" data-die-value="'+n+'" data-die-angle="'+pos.angle+'" aria-label="Zar '+n+'">'+Array.from({length:9},(_,i)=>'<i class="pip pip-'+i+'"></i>').join('')+'</span>'}).join('');
 const trough=(p)=>'<button type="button" class="tavla-trough '+(p===me?'my-trough':'opponent-trough')+'" '+(p===me?'data-bg-off':'disabled')+' aria-label="'+(p===me?'Pullarını topla':'Rakibin topladığı pullar')+'"><span class="tavla-trough-stack">'+pieces((p===0?1:-1)*(g?.off?.[p]||0))+'</span><b>'+(g?.off?.[p]||0)+'/15</b></button>';
 const finished=g?.phase==='done',canMove=your&&g.step==='move',canRoll=your&&['roll','opening'].includes(g.step);
 let actions=(!g||finished)?'<div class="game-actions">'+(finished?resultBanner(g,me):'')+'<button id="start" class="primary wide tavla-start" '+(!own?'disabled':'')+'>'+(finished?'Yeni el başlat':'Tavla oyna')+'</button>'+turnSettings(own)+(typeof pointsSettings==='function'?pointsSettings():'')+'</div>':me===null?'<p class="notice">Seyirci olarak izliyorsun.</p>':'<div class="tavla-actions"><button class="primary" id="bgRoll" '+(!canRoll?'disabled':'')+'>🎲 Zar at</button><button class="secondary" id="bgUndo" '+(!g.canUndo?'disabled':'')+'>↶ Geri al</button>'+(g.confirmTurn?'<button class="primary bg-confirm" id="bgConfirm" '+(your&&(g.step==='confirm'||canMove&&!moves.length)?'':'disabled')+'>✓ HAMLEYİ BİTİR</button>':canMove&&!moves.length?'<button class="primary" id="bgPass">Hamle yok · Pas</button>':'')+'<button type="button" id="bgOff" class="secondary '+(targets.some(m=>m.to===24)?'bg-target':'')+'" '+(!targets.some(m=>m.to===24)?'disabled':'')+'>Pul topla · '+(g.off[me]||0)+'/15</button><span class="tavla-action-note" aria-live="polite">'+(canRoll?(g.step==='opening'?'Açılış zarı için dokun.':'Sıra sende, zar at.'):canMove?(moves.length?(g.preferSmallFrom!==null&&g.preferSmallFrom!==undefined?'Geri alındı. Pula dokun: uygunsa küçük zar; toplarken çift dokun.':moves.some(m=>m.to===24)?'Toplamak için pula çift dokun; ilerlemek için tek dokun.':'İlerlemek için pula tek dokun veya sürükle.'):'Hamle yok, ✓ ile bitir.'):your&&g.step==='confirm'?'Hamleni ✓ ile onayla.':'Rakibin hamlesi bekleniyor.')+'</span></div>';
 return '<div class="game-meta"><button id="tavlaSalon" class="secondary tavla-salon">‹ Salona dön</button><button id="gameSound" class="subtle">🔊 Ses ayarları</button><button id="reactionOpen" class="subtle">☺ Emoji</button></div><div class="reaction-strip">'+(room.reactions||[]).filter(r=>r.kind!=='patakla'||jokeVisuals).map(reactionChip).join('')+'</div><div class="tavla-game"><div class="tavla-profile tavla-opponent-profile">'+compactSeatMarkup(room,g,other)+'<span class="tavla-score">Puan '+(room.scores[other]||0)+' · Toplanan '+(g?.off[other]||0)+'/15</span></div><div class="tavla-table-layout"><div class="tavla-board" aria-label="Tavla tahtası">'+half(top.slice(0,6),'tavla-top')+bar(other)+half(top.slice(6),'tavla-top')+'<div class="tavla-dice-tray '+(g?.soundEvents?.at(-1)?.kind==='roll'?'rolled':'')+'">'+(showDice||'<span class="tavla-dice-ready">Zar bekleniyor</span>')+'<span class="tavla-remaining">'+(g?.step==='move'?'Kalan: '+(g.remaining.join(' · ')||'—'):'')+'</span></div>'+half(bottom.slice(0,6),'tavla-bottom')+bar(base)+half(bottom.slice(6),'tavla-bottom')+'</div><div class="tavla-trough-panel">'+trough(other)+trough(base)+'</div></div><div class="tavla-profile tavla-own-profile">'+compactSeatMarkup(room,g,base,me!==null)+'<span class="tavla-score">Puan '+(room.scores[base]||0)+' · Toplanan '+(g?.off[base]||0)+'/15</span></div>'+actions+'</div>'+voicePanel()+'<button class="subtle wide" id="rules">Oyun kuralları</button>';
}
function bgCurrentMoves(){const g=room?.game;return g?.phase==='play'&&g.turn===room.seat&&g.step==='move'&&!busy?(g.legal||[]):[]}
function bgTarget(from,to){return bgCurrentMoves().filter(m=>m.from===from&&m.to===to).sort((a,b)=>b.die-a.die)[0]}
function bgSelectPoint(from){
 bgSelected=from;
 const matches=bgCurrentMoves().filter(m=>m.from===from);
 document.querySelectorAll('[data-bg-point]').forEach(b=>{const n=+b.dataset.bgPoint;b.classList.toggle('bg-selected',n===from);b.classList.toggle('bg-target',matches.some(m=>m.to===n))});
 document.querySelectorAll('[data-bg-bar]').forEach(b=>b.classList.toggle('bg-selected',from===-1));
 const off=$('bgOff');if(off){off.disabled=!matches.some(m=>m.to===24);off.classList.toggle('bg-target',!off.disabled)}
 document.querySelectorAll('[data-bg-off]').forEach(b=>b.classList.toggle('bg-target',matches.some(m=>m.to===24)));
}
function bgTapPoint(to){
 if(Date.now()<bgIgnoreClickUntil)return;
 const g=room?.game,legal=bgCurrentMoves();if(!legal.length)return;
 const fromMoves=legal.filter(m=>m.from===to),canCollect=fromMoves.some(m=>m.to===24),key=[room.id,g.round,g.actions,to].join(':'),at=Date.now();
 if(canCollect&&bgLastTap?.key===key&&at-bgLastTap.at<=1100){bgLastTap=null;return play({kind:'quick',from:to})}
 const selectedMove=bgTarget(bgSelected,to);
 if(selectedMove){bgLastTap=null;return play({kind:'move',...selectedMove})}
 if(canCollect){
  // First tap selects only. No pul is borne off until the player double taps
  // it, explicitly chooses the trough, or drags it there.
  bgLastTap={key,at};bgSelectPoint(to);return;
 }
 if(fromMoves.length){const quickKey=[room.id,g.round,to].join(':');if(bgLastQuick?.key===quickKey&&at-bgLastQuick.at<250)return;bgLastQuick={key:quickKey,at};bgLastTap=null;bgSelected=null;return play({kind:'quick',from:to})}
}
function bgDropTarget(x,y){
 const el=document.elementFromPoint(x,y);if(el?.closest('[data-bg-off],#bgOff'))return 24;
 const b=el?.closest('[data-bg-point]');return b?+b.dataset.bgPoint:null;
}
function bgBindPoint(b,from){
 b.onclick=()=>bgTapPoint(from);b.ondblclick=e=>e.preventDefault();
 b.onpointerdown=e=>{
  if(e.button!==0||e.isPrimary===false||!bgCurrentMoves().some(m=>m.from===from))return;
  bgDrag={id:e.pointerId,from,x:e.clientX,y:e.clientY,room:room.id,actions:room.game.actions,ghost:null};
  try{b.setPointerCapture(e.pointerId)}catch{}
 };
 b.onpointermove=e=>{
  const d=bgDrag;if(!d||d.id!==e.pointerId)return;
  if(!d.ghost&&Math.hypot(e.clientX-d.x,e.clientY-d.y)>8){
   const checker=b.querySelector('.tavla-checker');if(!checker)return;
   playEffect('checker-slide').catch(()=>{});d.ghost=checker.cloneNode(true);d.ghost.classList.add('tavla-drag-ghost');document.body.append(d.ghost);bgSelectPoint(from);
  }
  if(d.ghost){d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';if(e.cancelable)e.preventDefault()}
 };
 const finish=(e,cancel=false)=>{
  const d=bgDrag;if(!d||d.id!==e.pointerId)return;bgDrag=null;if(!d.ghost)return;
  d.ghost.remove();bgIgnoreClickUntil=Date.now()+450;bgLastTap=null;
  if(cancel||room?.id!==d.room||room.game?.actions!==d.actions)return;
  const to=bgDropTarget(e.clientX,e.clientY),m=bgTarget(d.from,to);
  if(m)play({kind:'move',...m});else toast('Bu haneye geçerli zarla gidilemiyor.');
 };
 b.onpointerup=e=>finish(e);b.onpointercancel=e=>finish(e,true);b.onlostpointercapture=e=>finish(e,true);
}
function bindTavla(){
 if(room?.type!=='tavla')return;
 bind('tavlaSalon',returnToSalon);bind('bgRoll',()=>play({kind:'roll'}));bind('bgPass',()=>play({kind:'pass'}));bind('bgConfirm',()=>play({kind:'confirm'}));bind('bgUndo',()=>{bgLastTap=null;play({kind:'undo'})});
 document.querySelectorAll('[data-bg-point]').forEach(b=>bgBindPoint(b,+b.dataset.bgPoint));document.querySelectorAll('[data-bg-bar]').forEach(b=>bgBindPoint(b,-1));
 document.querySelectorAll('[data-bg-off]').forEach(b=>b.onclick=()=>bgTapPoint(24));bind('bgOff',()=>bgTapPoint(24));
}
function resultBanner(g,me){if(!g||g.phase!=='done'||me===null)return '';const result=tableResult(g,me,room.rules);return '<div role="status" class="game-result result-reveal '+result+'"><strong>'+(result==='win'?'🏆 BRAVO, KAZANDIN':result==='draw'?'BERABERE':'KAYBETTİN')+'</strong><span>'+esc(g.notice)+'</span>'+(g.gpDelta?.[me]?' <b class="gp-change">GP '+(g.gpDelta[me]>0?'+':'')+g.gpDelta[me]+'</b>':'')+'</div>'+personalEndButtons()}
function tableView(){if(room.type==='tavla')return tavlaView();let g=room.game,me=room.seat,own=room.owner===room.me,seat0=me??0;let center='';if(g?.type==='batak'){center='<div class="batak-round-info">El '+g.round+'/'+(g.matchHands??room.batakHands??9)+' · İhale '+(g.bid||'–')+'</div>'+batakLeadMarkup(g)+batakTrickMarkup(g,room.seats)}else if(g?.type==='hoskin'){
 if(['play','done'].includes(g.phase))center='<div class="ho-center-contract"><strong id="hoLeadSuit">'+hoLeadText(g)+'</strong><b>İHALE '+g.bid+'</b></div>'+hoTrickMarkup(g,room.seats);
 else center=`<div class="round">El ${g.round} · İhale ${g.bid||g.rules.minBid}</div>${Number.isInteger(g.trump)?'<strong class="ho-trump-light">✦ KOZ '+['MAÇA','KUPA','KARO','SİNEK'][g.trump]+' ✦</strong>':''}${hoBurialCenter(g,me)}${g.phase==='prebid'?'<strong class="ho-calc-table-status">'+g.calcReady.filter(Boolean).length+' / '+g.calcReady.length+' HAZIR · İhale bekliyor</strong>':hoTrickMarkup(g,room.seats)}`;
 if(g.phase==='bid'&&me!==null&&g.turn===me)center+=hoBidMarkup(g);
}
else if(g){center=(g.type==='okey'?'<div class="batak-round-info">Oyun '+g.round+'/'+(g.matchHands??room.okeyHands??9)+'</div>':'')+okeyPiles(g,me)+(g.type==='okey'?okeyMeldBoard(g,me):'');}

const compact=isOkeyGame(g)?{top:'',bottom:''}:landscapeSeats(room,g);const activeTurn=g&&g.phase!=='done';const mineTurn=activeTurn&&me!==null&&g.turn===me;const seats=room.type==='hoskin'?'':Array.from({length:room.seats.length},(_,pos)=>{let idx=(seat0+(['classic','okey','batak'].includes(g?.type||room.type)?[0,3,2,1][pos]:room.seats.length===3?[0,2,1][pos]:pos))%room.seats.length,m=room.seats[idx];return `<div class="seat pos${pos} ${me!==null&&idx===me?'my-seat':''} ${(room.reactions||[]).some(r=>r.target===m?.id&&r.kind==='nudge')?'nudged-seat':''} ${m?.online?'online':''} ${activeTurn&&g.turn===idx?'turn':''} ${batakTrickWinner(g)===idx?'trick-winner':''}" data-scene-seat="${idx}"><b class="seat-name" title="${esc(m?.name||'Boş')}"${seatReactionAttrs(room,m)}>${esc(seatInitials(m?.name))}</b>${activeTurn&&g.turn===idx?'<span class="turn-marker">▶ '+(idx===me?'SENDE':'SIRADA')+'</span>':''}${isOkeyGame(g)&&m&&idx!==me?'<span class="opponent-rack" aria-hidden="true"><img src="/icon-192.png" alt=""><em>KAHVE ZAMANI</em></span>':''}<small>${m?(m.voice?'🎙 ':'')+(m.id===room.owner?'Yönetici':m.bot?'Robot':m.online?'Oyuncu':'Çevrimdışı'):'Boş koltuk'}${room.rules?.teams?' · T'+(idx%2+1):''}${g&&g.type!=='batak'?' · '+g.counts[idx]:''}</small>${batakSeatBadge(room,g,idx)}<small class="seat-score">${room.scores[idx]??(room.type==='classic'?32:0)}</small>${Number.isFinite(m?.gp)?'<small class="seat-gp">GP '+formatGP(m.gp)+'</small>':''}</div>`}).join('');
let html=`<div class="game-meta">${room.rules?.teams?'<span>Eşli · 1&3 / 2&4</span>':''}<button id="gameSound" type="button" class="subtle" aria-label="Ses ve müzik ayarları">🔊 Ses ayarları</button><button id="reactionOpen" class="subtle">☺ Emoji</button></div><div class="reaction-strip" aria-live="polite">${(room.reactions||[]).filter(r=>r.kind!=='patakla'||jokeVisuals).map(reactionChip).join('')}</div><div class="game-board ${(g?.type||room.type)==='batak'?'batak-board card-table-board ':(g?.type||room.type)==='hoskin'?'hoskin-board card-table-board '+(g?.phase==='bury-select'&&me===g.bidder?'ho-exchanging ':''):''}${['okey','classic'].includes(g?.type||room.type)?'okey-board '+(!g?'okey-lobby':''):''}"><div class="felt-wrap ${g?.type==='hoskin'&&['play','done'].includes(g.phase)?'ho-perimeter-layout '+(room.seats.length===3?'ho-perimeter-three':'ho-perimeter-four'):''}">${compact.top}<div class="felt"><div class="felt-content"><div class="felt-brand">${esc(clubTitle.toLocaleUpperCase('tr-TR'))}</div>${!g?'<div class="felt-status">'+esc(statusText())+'</div>':''}${center}</div>${seats}</div>${compact.bottom}</div>`;
if(!g||g.phase==='done'){if(g?.type==='classic'&&g.winningHand)html+='<section class="panel stack"><h3>'+esc(room.seats[g.winner]?.name||'Oyuncu')+' · kazanan el</h3><div class="winning-hand">'+g.winningHand.map(c=>tile(c,g)).join('')+'</div></section>';html+=resultBanner(g,me)+`<div class="game-actions">${g?.phase==='done'?'<div class="notice">'+esc(g.notice)+' Puanlar güncellendi.</div>'+(g.type==='hoskin'&&g.matchWinner!==undefined?hoFinalRanking(g):''):''}${turnSettings(own)}${pointsSettings()}${['batak','okey'].includes(g?.type)?batakRanking(g):''}<button class="primary wide" id="start" ${!own?'disabled':''}>${g?.matchWinner!==undefined?'Yeni oyun başlat':g?'Yeni el başlat':'Oyunu başlat'}</button>${g?.phase==='done'&&isOkeyGame(g)?'<button class="secondary wide" id="okeyLeaveTable">Masadan ayrıl</button>':''}</div>`}
else if(me!==null&&g.hand){html+=`<div class="panel stack player-hand ${isOkeyGame(g)?'okey-hand':''} ${mineTurn?'my-turn-hand':''}"><div class="row"><h3>${isOkeyGame(g)?'Istakan':'Elin'}</h3>${g.type==='classic'&&g.indicatorHolder===me&&g.actions<4?'<strong class="indicator-award">✦ GÖSTERGE VAR ✦</strong>':''}${g.type==='hoskin'&&g.phase==='play'?'':'<span class="muted">'+(g.type==='hoskin'&&g.phase==='bury-select'&&me===g.bidder?g.hand.length-hoExchangeTray(g).length:g.hand.length)+' '+(isOkeyGame(g)?'taş':'kart')+'</span>'}</div> ${g.type==='hoskin'?hoControls(g):g.type==='batak'?batakControls(g):okeyControls(g)}</div>`}
else html+='<div class="notice">Seyirci olarak izliyorsun. Boşalan koltuğa Katılımcılar bölümünden geçebilirsin.</div>';
html+='</div>';if(room.type==='hoskin')html+=hoScorePanel(g,own);html+=voicePanel();if(g?.type!=='batak'||g.phase==='done')html+=`<section class="panel"><h3>Puan durumu</h3><table class="stats"><thead><tr><th>Oyuncu</th><th>Bu el</th><th>Toplam</th><th>Hamle süresi</th></tr></thead><tbody>${room.seats.map((m,i)=>`<tr><td>${esc(m?.name||'Boş')}</td><td>${g?.type==='batak'?g.won[i]:g?.type==='hoskin'?(g.delta?.[i]??((g.meldPoints[i]??0)+g.cardPoints[i])):(g?.tableDelta?.[i]??g?.delta?.[i])??(g?.type==='okey'&&g.discardPenalties?.[i]?('+'+g.discardPenalties[i]+' ceza'):'—')}</td><td>${room.scores[i]}</td><td>${g?.turnMs?elapsed(g.turnMs[i]):'—'}</td></tr>`).join('')}</tbody></table></section>`;html+='<button class="subtle wide" id="rules">Oyun kuralları</button>';return html
}
function sortedCardGroups(g,mode='suit'){
 const ho=g.type==='hoskin',n=ho?5:13, suit=c=>Math.floor(c/n)%4,rank=c=>ho?c%5:([0,1,2,3,4,5,6,7,11,8,9,10,12][c%13]);
 let order=[0,1,3,2];
 if(mode==='trump'&&Number.isInteger(g.trump))order=[g.trump,...order.filter(i=>i!==g.trump)];
 return order.map(i=>({suit:i,cards:g.hand.filter(c=>suit(c)===i).sort((a,b)=>rank(b)-rank(a)||a-b)})).filter(x=>x.cards.length);
}
function batakFocusSuit(g){
 if(g?.type!=='batak'||g.phase!=='play'||!g.hand?.length||!g.trick?.length)return null;
 const suit=c=>Math.floor(c/13),lead=suit(g.trick[0].card);
 if(g.legal?.length){
  const legalSuits=new Set(g.legal.map(suit));
  return legalSuits.size===1?[...legalSuits][0]:null;
 }
 if(g.hand.some(c=>suit(c)===lead))return lead;
 if(Number.isInteger(g.trump)&&g.hand.some(c=>suit(c)===g.trump))return g.trump;
 return null;
}
// Preview the led suit immediately, even before this player's turn.
function hoFocusSuit(g){
 if(g?.type!=='hoskin'||g.phase!=='play'||!g.hand?.length||!g.trick?.length)return null;
 const suit=c=>Math.floor(c/5)%4;
 if(g.legal?.length){
  const suits=new Set(g.legal.map(suit));
  return suits.size===1?[...suits][0]:'free';
 }
 if(g.rules?.follow==='free')return 'free';
 const led=suit(g.trick[0].card);
 if(g.hand.some(c=>suit(c)===led))return led;
 if(Number.isInteger(g.trump)&&g.hand.some(c=>suit(c)===g.trump))return g.trump;
 return 'free';
}
let cardSortMode='suit';
function cardHand(g){
 const renderer=g.type==='hoskin'?hoCard:card;
 const batak=g.type==='batak',fanGame=batak||g.type==='hoskin';let groups=sortedCardGroups(g,cardSortMode);
 if(fanGame&&Number.isInteger(g.trump)){
  const prior=groups;groups=[...([0,1,3,2].filter(i=>i!==g.trump)),g.trump].map(suit=>prior.find(x=>x.suit===suit)||{suit,cards:[]});
 }
 if(g.type==='hoskin'){
  const ready=g.phase==='play'&&g.turn===room.seat&&Date.now()>=(g.trickRevealUntil||0),focus=hoFocusSuit(g);
  if(focus==='free'){
   const allowed=g.legal?.length?new Set(g.legal):new Set(g.hand);
   const freeCards=groups.flatMap(group=>group.cards.filter(c=>allowed.has(c)));
   groups=[{suit:'free',cards:freeCards},...groups.map(group=>({...group,cards:group.cards.filter(c=>!allowed.has(c))})).filter(group=>group.cards.length)];
  }else if(focus!==null){
   groups=groups.filter(group=>group.cards.length).sort((a,b)=>Number(b.suit===focus)-Number(a.suit===focus));
  }
  return '<div class="hand ordered-hand batak-hand-grid ho-direct-hand'+(Number.isInteger(g.trump)?' has-trump':'')+(focus!==null?' ho-has-focus':'')+'" aria-label="Renklerine göre sıralı kâğıtların">'+groups.map(group=>{
   const free=group.suit==='free',name=free?'Serbest':['♠ Maça','♥ Kupa','♦ Karo','♣ Sinek'][group.suit],koz=g.trump===group.suit,active=focus===group.suit;
   const cards=group.cards.map(c=>renderer(c,true,!ready||!g.legal?.includes(c)).replace('data-card=','data-ho-play=').replace('data-ho-play=','data-ho-legal="'+(ready&&g.legal?.includes(c)?'true':'false')+'" data-ho-play=')).join('');
   const title=active?'OYNANACAK KÂĞITLAR · '+name.toLocaleUpperCase('tr-TR'):name;
   const caption=free?'<span class="suit-caption">'+title+'</span>':'<button class="suit-caption ho-expand-group '+([1,2].includes(group.suit)?'red-suit':'')+'" type="button" data-ho-expand="'+group.suit+'" aria-label="'+name+' grubunu çift dokunarak büyüt">'+title+(koz?' · KOZ':'')+(g.phase==='play'?'':' · '+group.cards.length)+' <span aria-hidden="true">⤢</span></button>';
   return '<div class="card-suit-group hoskin-suit-group fan-size-'+group.cards.length+(koz?' trump-group':'')+(active?' ho-focus-suit':'')+'" data-suit-group="'+group.suit+'">'+caption+'<div class="suit-cards">'+cards+'</div></div>';
  }).join('')+'</div>';
 }
 const focus=batakFocusSuit(g),legalSet=new Set(g.legal||[]);
 const groupHtml=group=>'<div class="card-suit-group'+(batak?' batak-suit-group fan-size-'+group.cards.length+(focus===group.suit?' batak-focus-suit':''):g.type==='hoskin'?' hoskin-suit-group':'')+(g.trump===group.suit?' trump-group':'')+'" '+(fanGame&&group.cards.length?'data-suit-group="'+group.suit+'" role="button" tabindex="0" ':'')+'aria-label="'+['Maça','Kupa','Karo','Sinek'][group.suit]+'"><span class="suit-caption '+([1,2].includes(group.suit)?'red-suit':'')+'">'+['♠ Maça','♥ Kupa','♦ Karo','♣ Sinek'][group.suit]+(g.trump===group.suit?' · KOZ':'')+(focus===group.suit?' · OYNANACAK RENK':'')+' · '+group.cards.length+'</span><div class="suit-cards">'+group.cards.map(c=>renderer(c).replace('<button type="button"','<span'+(batak?' data-batak-card="'+c+'"'+(legalSet.size?' data-batak-legal="'+legalSet.has(c)+'"':''):'')).replace('</button>','</span>')).join('')+'</div></div>';
 return '<div class="hand ordered-hand '+(fanGame?'batak-hand-grid'+(Number.isInteger(g.trump)?' has-trump':'')+(focus!==null?' batak-has-focus':''):'')+'" aria-label="Renklerine göre sıralı kâğıtların">'+groups.map(groupHtml).join('')+'</div>';
}
let batakDrag=null,batakSuppressClickUntil=0,batakRenderPending=false,localCardFlight=null;
function batakCanSwipe(g,c){
 return !busy&&['batak','hoskin'].includes(g?.type)&&g.phase==='play'&&g.turn===room.seat&&Date.now()>=(g.trickRevealUntil||0)&&g.hand?.includes(c)&&g.legal?.includes(c);
}
function batakTowardTable(x,y,endX,endY,box){
 if(!box)return false;
 const dx=endX-x,dy=endY-y,dist=Math.hypot(dx,dy);
 if(dist<28)return false;
 const tx=(box.left+box.right)/2-x,ty=(box.top+box.bottom)/2-y,d=Math.hypot(tx,ty);
 return d>0&&(dx*tx+dy*ty)/d>dist*.60;
}
function cardGestureTime(e){return Number.isFinite(e.timeStamp)?e.timeStamp:Date.now()}
function cardGestureSample(d,e){
 const t=cardGestureTime(e);
 d.samples.push({x:e.clientX,y:e.clientY,t});
 while(d.samples.length>1&&d.samples[0].t<t-120)d.samples.shift();
}
function cardDropKind(d,x,y,t,box){
 if(!box)return null;
 if(x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom&&Math.hypot(x-d.x,y-d.y)>10)return 'drop';
 // A flick is a fast recent movement aimed toward the felt, not just a short slow drag.
 for(const sample of d.samples){
  const elapsed=t-sample.t,dist=Math.hypot(x-sample.x,y-sample.y);
  if(elapsed>=12&&elapsed<=120&&dist>=28&&dist/elapsed>=.65&&batakTowardTable(sample.x,sample.y,x,y,box))return 'flick';
 }
 return null;
}
function clearBatakDrag(){
 if(batakDrag?.ghost)batakDrag.ghost.remove();
 batakDrag=null;
}
function hoBrowseDirection(dx,dy){return Math.hypot(dx,dy)<10?null:Math.abs(dx)>Math.abs(dy)*1.20?'browse':'throw'}
function bindBatakSwipe(b,c,fan=false){
 b.onpointerdown=e=>{
  if(e.button!==0||e.isPrimary===false||!batakCanSwipe(room?.game,c))return;
  clearBatakDrag();
  batakDrag={id:e.pointerId,c,x:e.clientX,y:e.clientY,key:batakTapKey(room.game,c),ghost:null,source:b,fan,samples:[]};
  cardGestureSample(batakDrag,e);
  if(room.game.type==='hoskin'){batakDrag.browseArea=b.closest?.(fan?'.batak-fan-scroll':'.suit-cards');batakDrag.browseStart=batakDrag.browseArea?.scrollLeft||0;batakDrag.direction=null;}
  try{b.setPointerCapture(e.pointerId)}catch{}
  // Lift the individual card immediately beneath the finger; no modal is needed.
  if(b.cloneNode&&b.getBoundingClientRect){
   const rect=b.getBoundingClientRect(),d=batakDrag,scale=fan?1:1.45;
   d.ghost=b.cloneNode(true);d.ghost.removeAttribute('data-card');d.ghost.removeAttribute('data-batak-card');d.ghost.removeAttribute('data-ho-play');d.ghost.classList.add('batak-drag-ghost');d.ghost.setAttribute('aria-hidden','true');
   Object.assign(d.ghost.style,{width:Math.min(rect.width*scale,150)+'px',height:Math.min(rect.height*scale,220)+'px',left:e.clientX+'px',top:e.clientY+'px'});
   (fan?dlg:document.body).append(d.ghost);
  }
 };
 b.onpointermove=e=>{
  const d=batakDrag;if(!d||d.id!==e.pointerId||d.source!==b)return;
  cardGestureSample(d,e);
  if(Math.hypot(e.clientX-d.x,e.clientY-d.y)>10)d.moved=true;
  if(d.browseArea){
   d.direction??=hoBrowseDirection(e.clientX-d.x,e.clientY-d.y);
   if(d.direction==='browse'){
    d.ghost?.remove();d.ghost=null;d.browseArea.scrollLeft=d.browseStart+d.x-e.clientX;
    if(e.cancelable)e.preventDefault();return;
   }
  }
  if(d.ghost){d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';if(d.moved&&e.cancelable)e.preventDefault()}
 };
 const finish=(e,cancel=false)=>{
  const d=batakDrag;if(!d||d.id!==e.pointerId||d.source!==b)return false;
  const moved=!!d.moved||Math.hypot(e.clientX-d.x,e.clientY-d.y)>12;clearBatakDrag();
  if(batakRenderPending){batakRenderPending=false;setTimeout(()=>{if(!batakDrag)render()},80)}
  if(!moved)return false;
  batakSuppressClickUntil=Date.now()+500;
  if(d.browseArea&&(d.direction==='browse'||(!d.direction&&hoBrowseDirection(e.clientX-d.x,e.clientY-d.y)==='browse')))return true;
  if(cancel||!batakCanSwipe(room?.game,c)||d.key!==batakTapKey(room.game,c))return true;
  const box=document.querySelector('.batak-board .felt, .hoskin-board .felt')?.getBoundingClientRect();
  const kind=cardDropKind(d,e.clientX,e.clientY,cardGestureTime(e),box);
  if(kind){
   localCardFlight={room:room.id,round:room.game.round,seat:room.seat,x:e.clientX,y:e.clientY,kind,at:Date.now()};
   lastBatakTap=null;if(fan)closeDialog();play({kind:'play',card:c});
  }
  return true;
 };
 b.onpointerup=e=>finish(e);b.onpointercancel=e=>finish(e,true);b.onlostpointercapture=e=>finish(e,true);
 return finish;
}
let lastBatakTap=null;
function batakTapKey(g,c){return [room.id,room.seat,g.type,g.round,g.actions,g.phase,c].join(':')}
function handleBatakFanTap(c,element=null){
 const g=room?.game;
 if(busy||!['batak','hoskin'].includes(g?.type)||g.phase!=='play'||g.turn!==room.seat||Date.now()<(g.trickRevealUntil||0)||!g.hand.includes(c)||!g.legal.includes(c))return;
 if(g.type==='hoskin'){lastBatakTap=null;if($('batakFan'))closeDialog();return play({kind:'play',card:c});}
 const at=Date.now(),key=batakTapKey(g,c);
 if(lastBatakTap?.key===key&&at-lastBatakTap.at<=1200){
  lastBatakTap=null;closeDialog();return play({kind:'play',card:c});
 }
 lastBatakTap={key,at};
 dc.querySelectorAll('[data-card]').forEach(b=>{b.classList.toggle('fan-armed',+b.dataset.card===c);b.setAttribute('aria-pressed',String(+b.dataset.card===c))});
 element?.setAttribute('aria-pressed','true');
}
function openBatakSuit(suit){
 const g=room?.game;if(!['batak','hoskin'].includes(g?.type)||g.phase==='done')return closeDialog();
 const cards=sortedCardGroups(g).find(x=>x.suit===suit)?.cards||[];
 if(!cards.length)return closeDialog();
 const prior=$('batakFan'),priorScroll=prior?.querySelector?.('.batak-fan-scroll')?.scrollLeft||0;
 if(prior&&prior.dataset?.fanSuit!==undefined&&+prior.dataset.fanSuit!==suit)lastBatakTap=null;
 const ready=g.phase==='play'&&g.turn===room.seat&&Date.now()>=(g.trickRevealUntil||0);
 const legal=g.legal||[],renderer=g.type==='hoskin'?hoCard:card;
 const signature=[room.id,g.type,g.round,g.actions,g.phase,g.turn,suit,ready,cards.join(','),legal.join(',')].join(':');
 if(prior?.dataset?.fanSignature===signature)return;
 dialog('<div id="batakFan" class="batak-fan '+(g.type==='hoskin'?'hoskin-fan':'')+'" data-ready="'+ready+'" data-fan-suit="'+suit+'"><div class="row"><h2 class="grow">'+['♠ Maça','♥ Kupa','♦ Karo','♣ Sinek'][suit]+'</h2><button id="closeBatakFan" class="subtle">Kapat ×</button></div><p class="muted">'+(ready?(g.type==='hoskin'?'Kâğıdı masaya sürükle, hızlıca it veya bir kez dokun.':'Kâğıdı masaya bırak, hızlıca it veya çift dokun.')+' Soluk kâğıtlar kurala uygun değil.':'Kâğıtlarını inceleyebilirsin.')+'</p><div class="batak-fan-scroll"><div class="batak-fan-cards">'+cards.map(c=>renderer(c,ready,!ready||!legal.includes(c))).join('')+'</div></div></div>');
 const fan=$('batakFan');if(fan?.dataset)fan.dataset.fanSignature=signature;if(g.type==='hoskin'&&fan?.querySelector?.('.batak-fan-scroll'))bindHoBrowseArea(fan.querySelector('.batak-fan-scroll'));
 const scroll=fan?.querySelector?.('.batak-fan-scroll');if(scroll&&prior&&+prior.dataset?.fanSuit===suit)scroll.scrollLeft=priorScroll;
 $('closeBatakFan').onclick=()=>{lastBatakTap=null;closeDialog()};
 dc.querySelectorAll('[data-card]').forEach(b=>{
  const c=+b.dataset.card,armed=lastBatakTap?.key===batakTapKey(g,c)&&Date.now()-lastBatakTap.at<=1200;
  b.classList.toggle('fan-armed',armed);b.setAttribute('aria-pressed',String(armed));
  const finish=bindBatakSwipe(b,c,true);
  let touchAt=-Infinity;
  b.onpointerup=e=>{const moved=finish(e);if(e.pointerType!=='mouse'&&e.isPrimary!==false){touchAt=Date.now();if(!moved&&!b.disabled&&Date.now()>=batakSuppressClickUntil)handleBatakFanTap(c,b)}};
  b.onclick=e=>{if(!b.disabled&&Date.now()>=batakSuppressClickUntil&&(e.detail===0||Date.now()-touchAt>500))handleBatakFanTap(c,b)};
  b.ondblclick=e=>e.preventDefault();
 });
}
let hoGroupTap=null;
function hoHandleGroupTap(suit,keyboard=false){
 const g=room?.game;if(g?.type!=='hoskin')return;
 const key=[room.id,g.round,g.actions,suit].join(':'),at=Date.now();
 if(keyboard||(hoGroupTap?.key===key&&at-hoGroupTap.at<=650)){hoGroupTap=null;openBatakSuit(suit);return}
 hoGroupTap={key,at};
}
function bindHoBrowseArea(el){
 let drag=null;
 el.addEventListener('pointerdown',e=>{
  if(e.button!==0||e.pointerType!=='mouse'||e.target.closest('[data-ho-play]:not(:disabled),[data-card]:not(:disabled)'))return;
  drag={id:e.pointerId,x:e.clientX,left:el.scrollLeft};try{el.setPointerCapture(e.pointerId)}catch{}
 });
 el.addEventListener('pointermove',e=>{if(drag?.id===e.pointerId&&Math.abs(e.clientX-drag.x)>8){el.scrollLeft=drag.left+drag.x-e.clientX;batakSuppressClickUntil=Date.now()+500;}});
 const end=e=>{if(drag?.id===e.pointerId)drag=null;};el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
}
function openBatakFanBindings(){
 if(room?.type==='hoskin')document.querySelectorAll('.ho-direct-hand .suit-cards').forEach(bindHoBrowseArea);
 document.querySelectorAll('[data-batak-card]').forEach(b=>bindBatakSwipe(b,+b.dataset.batakCard));
 document.querySelectorAll('[data-suit-group]').forEach(b=>{
  if(room?.type==='hoskin'){
   b.onclick=e=>{if(Date.now()>=batakSuppressClickUntil&&!e.target.closest('[data-ho-play]'))hoHandleGroupTap(+b.dataset.suitGroup,e.detail===0)};
  }else{
   b.onclick=()=>{if(Date.now()>=batakSuppressClickUntil)openBatakSuit(+b.dataset.suitGroup)};
   b.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openBatakSuit(+b.dataset.suitGroup)}};
  }
 });
 document.querySelectorAll('[data-ho-play]').forEach(b=>{
  const c=+b.dataset.hoPlay;bindBatakSwipe(b,c);
  b.onclick=e=>{e.stopPropagation();if(!b.disabled&&Date.now()>=batakSuppressClickUntil)handleBatakFanTap(c,b)};
 });
}
function auctionPanel(g){
 const yours=g.turn===room.seat;
 return '<section class="auction-panel compact-auction">'+(yours?'<strong class="auction-status">'+(g.phase==='bid'?'SIRA SENDE · Teklifini seç':'SIRA SENDE · İhaleyi aldın')+'</strong>':'<strong class="auction-status">'+(g.phase==='bid'?'Teklif bekleniyor':'Koz seçiliyor')+'</strong>')+'</section>';
}
function batakControls(g){
 const yours=g.turn===room.seat;
 let ctrl='';
 if(g.phase==='bid'&&yours){
  const values=Array.from({length:9},(_,i)=>i+5).filter(v=>v>g.bid);
  ctrl='<div class="bid-panel"><strong>Kaç el alırsın?</strong><div class="bid-buttons">'+values.map(v=>'<button type="button" class="primary" data-bid="'+v+'">'+v+'</button>').join('')+'<button type="button" class="secondary pass-button" data-bid-pass title="Yalnız bu tur geç">PAS</button><button type="button" class="secondary pass-button" data-bid="0" title="İhaleden kesin çık">TAMAM</button></div></div>';
 }else if(g.phase==='trump'&&yours)ctrl='<div class="bid-panel"><strong class="gold-trump-prompt">Kozunu seç</strong><div class="bid-buttons">'+['♠ Maça','♥ Kupa','♦ Karo','♣ Sinek'].map((name,i)=>'<button type="button" class="secondary" data-trump="'+i+'">'+name+'</button>').join('')+'</div></div>';
 if(g.phase==='bid-confirm'&&yours)ctrl='<div class="bid-panel"><strong>En yüksek teklif: '+g.bid+'</strong><button type="button" class="primary wide" id="hoConfirmBid">✓ TAMAM</button></div>';
 if(['bid','bid-confirm','trump'].includes(g.phase))return auctionPanel(g)+ctrl+cardHand(g);
 return cardHand(g)+'<p class="muted">'+(yours?(g.legal?.length===1?'Tek geçerli kâğıt otomatik oynanıyor.':'Kâğıdı masaya bırak veya hızlıca it. İstersen grubu büyütüp çift dokun.'):'Diğer oyuncunun hamlesi bekleniyor.')+'</p>';
}
// Both opening choices independently evaluate the same hand. Sorting is not opening.
function openingChoice(g,mode){
 const manual=groups.length>0,plan=manual?{groups:groups.map(x=>[...x])}:rackPlan(g,mode);
 if(!manual)return okeyOpeningPlan(plan,g,g.hand,mode);
 const flat=plan.groups.flat(),values=plan.groups.map(x=>validateMeld(x,g,mode==='pairs')),value=values.reduce((n,v)=>n+(v??0),0);
 const valid=values.every(v=>v!==null)&&new Set(flat).size===flat.length&&flat.every(c=>g.hand.includes(c))&&flat.length<g.hand.length&&(!g.fromDiscard||flat.includes(g.takenTile));
 return {groups:plan.groups,value,canOpen:valid&&(mode==='pairs'?plan.groups.length>=5:value>=okeyOpeningMinimum(g,room.seat)),valid};
}
function submitOkeyOpening(mode){
 const g=room.game;
 if(!g||g.type!=='okey'||g.phase!=='play'||g.turn!==room.seat||g.step!=='discard'||g.opened[room.seat]||busy)return;
 const p=openingChoice(g,mode);
 if(p.canOpen)return play({kind:'open',mode,groups:p.groups});
}
function okeyOpeningActions(g){
 const minimum=okeyOpeningMinimum(g,room.seat),seri=openingChoice(g,'sets'),cift=openingChoice(g,'pairs');
 const turn=g.turn===room.seat&&g.step==='discard'&&g.phase==='play';
 const count=groups.length&&cift.valid===false?0:cift.groups.length,points=groups.length&&seri.valid===false?0:seri.value;
 return '<div class="okey-opening-actions" aria-label="El açma seçenekleri"><button type="button" class="primary okey-open-button" id="openSets" '+(turn&&seri.canOpen?'':'disabled')+'><strong>SERİ AÇ</strong><small>'+points+' / '+minimum+' puan</small></button><button type="button" class="primary okey-open-button" id="openPairs" '+(turn&&cift.canOpen?'':'disabled')+'><strong>ÇİFT AÇ</strong><small>'+count+' / 5 çift</small></button></div>';
}
function okeyControls(g){
 const your=g.turn===room.seat,sel=selected.length;
 const base=okeyRack(g)+rackSortBar(g);
 const draw='<p class="own-turn-prompt" role="status">SIRA SENDE</p>';
 if(g.type==='classic'){
  const win=your&&g.step==='discard'?classicWins(g):new Map(),winning=sel===1&&win.has(selected[0]);
  return base+(your?g.step==='draw'?draw:`<div class="row wrap"><button class="${winning?'secondary':'primary'} grow" id="discard" ${sel!==1?'disabled':''}>Seçili taşı at</button>${winning?'<button class="primary grow" id="classicFinish">Okey! Bitir</button>':''}${g.fromDiscard?'<button class="secondary" id="returnTile">Geri ver</button>':''}</div>${win.size?'<p class="win-hint">Bitebilen taşın üzerinde çift dokun veya Bitir seç.</p>':''}`:'<p class="muted">Diğer oyuncu oynuyor. Istakanı dizebilirsin.</p>');
 }
 return base+`<div class="okey-opening-status">${g.opened[room.seat]?'✓ Elin açık · uygun kırmızı kalpli taşları doğrudan gruba işle':('Açma seçeneğini seç')}<span>İşler taş atışı +101 ceza</span></div>${!g.opened[room.seat]?okeyOpeningActions(g):''}${groups.length?'<div class="melds">'+groups.map(x=>'<span class="meld">'+x.map(c=>tile(c,g)).join('')+'</span>').join('')+'</div><button class="subtle" id="clearGroups">Grupları geri al</button>':''}
 ${your?g.step==='draw'?draw:`<div class="row wrap"><button class="primary grow" id="discard" ${sel!==1||groups.length||g.fromDiscard?'disabled':''}>Seçili taşı at</button>${g.fromDiscard?'<button class="secondary" id="returnTile">Taşı geri ver</button>':''}</div>
 ${!g.opened[room.seat]?`<button class="secondary" id="addGroup" ${sel<2?'disabled':''}>Seçili taşlardan grup oluştur</button>`:'<button class="secondary" id="meld" '+(sel<2?'disabled':'')+'>Grubu masaya işle</button>'}
 ${g.opened[room.seat]&&sel===1&&g.melds.some(m=>okeyMeldExtension(m,selected[0],g))?'<p class="win-hint">Seçili taşı işlemek için masada aydınlanan gruba dokun.</p>':''}`:'<p class="muted">Diğer oyuncu oynuyor. Istakanı dizebilirsin.</p>'}`;
}

function voicePanel(){let mine=room.members.find(x=>x.id===room.me);const n=room.members.filter(m=>m.voice).length;return `<section class="voicepanel row"><div class="grow"><strong>🎙 Canlı sesli sohbet</strong><small>${voiceStatus|| (n?n+' kişi sesli sohbette':'Mikrofonun kapalı')}</small></div><button class="${localStream?'secondary':'primary'}" id="voiceToggle">${localStream?'Sesten çık':'Sese katıl'}</button>${localStream?'<button class="subtle" id="muteToggle">'+(muted?'Sesi aç':'Sustur')+'</button>':''}</section>`}
function peopleView(){let own=room.owner===room.me;return voicePanel()+`<section class="panel"><h3>Katılımcılar · ${room.members.length}</h3>${room.members.map(m=>`<div class="role-row">${avatarMarkup(m)}<div class="grow"><strong><span class="statusdot ${m.online?'':'offline'}"></span>${esc(m.name)}${m.id===room.me?' (Sen)':''}</strong><div class="muted">${m.id===room.owner?'Yönetici · ':''}${m.seat===null?'Seyirci':(m.seat+1)+'. oyuncu'}${m.voice?' · 🎙':''}</div></div>${own&&m.id!==room.me&&m.seat!==null?'<button class="subtle" data-spectator="'+m.id+'">Seyirci yap</button>':''}${own&&m.seat===null?room.seats.map((s,i)=>!s||!s.online||s.bot?'<button class="subtle" data-assign="'+m.id+'" data-seat="'+i+'">Koltuk '+(i+1)+'</button>':'').join(''):''}${m.id!==room.me?'<button class="subtle report-button" data-report-member="'+m.id+'">Şikâyet</button>':''}</div>`).join('')}</section>${room.seat===null?'<section class="panel stack"><h3>Boş koltuğa geç</h3>'+room.seats.map((s,i)=>!s||!s.online||s.bot?'<button class="secondary" data-claim="'+i+'">'+(i+1)+'. koltuğa otur</button>':'').join('')+'</section>':''}<button class="danger wide" id="leave">Masadan ayrıl</button>`}
function chatMessage(m){
 if(m.music)return '<div class="message"><strong>'+esc(m.name)+'</strong><div class="file-message"><span>🎵 '+(m.music.provider==='youtube'?'YouTube önerisi':'Radyo önerisi')+'</span><button class="secondary" data-music-message="'+esc(m.id)+'">Dinlemek istiyorum</button></div></div>';
 return '<div class="message"><strong>'+esc(m.name)+'</strong><p>'+esc(m.text)+'</p></div>';
}
function chatView(draft){return voicePanel()+`<section class="panel stack"><h3>Yazılı sohbet</h3><div class="chat-list" id="chatList">${room.chat.length?room.chat.map(chatMessage).join(''):'<p class="muted">İlk mesajı sen yaz.</p>'}</div><form id="chatForm" class="row"><input id="chatInput" maxlength="500" placeholder="Mesaj yaz…" value="${esc(draft)}"><button class="primary">Gönder</button></form></section>`}
function chatRoomView(draft){return '<div class="notice">Odada kalma süren: <b id="roomClock"></b></div>'+voicePanel()+`<section class="panel stack"><h3>Şu an odada</h3><div class="chat-members">${room.members.filter(m=>m.online).map(m=>`<div class="chat-member"><span class="chat-avatar" aria-hidden="true">${esc((m.name||'?').slice(0,1).toLocaleUpperCase('tr-TR'))}</span><div class="grow"><strong>${esc(m.name)}${m.id===room.me?' (Sen)':''}</strong><small>${m.voice?'🎙 Sesli sohbette':'Mikrofon kapalı'} · Konuşma tahmini: ${elapsed(m.speechMs||0)} · Ses bağlantısı: ${elapsed(m.voiceMs||0)}</small>${m.id!==room.me?'<button class="subtle" data-mute-peer="'+m.id+'">'+(mutedPeers.has(m.id)?'Sesi aç':'Sustur')+'</button><button class="subtle report-button" data-report-member="'+m.id+'">Şikâyet</button>':''}</div></div>`).join('')}</div></section><section class="panel stack"><h3>Yazılı sohbet</h3><div class="chat-list" id="chatList">${room.chat.length?room.chat.map(chatMessage).join(''):'<p class="muted">Hoş geldin! İlk mesajı sen yaz.</p>'}</div><form id="chatForm" class="row"><input id="chatInput" maxlength="500" placeholder="Mesaj yaz…" value="${esc(draft)}"><button class="primary">Gönder</button></form></section><button class="secondary wide" id="chatExit">Salona dön</button>`}
function startChoiceDialog(){
 if(!room||room.owner!==room.me||room.game&&room.game.phase!=='done')return;
 const id=room.id,ready=room.seats.every(seat=>seat?.online);
 dialog('<h2>Oyunu nasıl başlatalım?</h2><div class="stack"><button class="primary" id="startRobots">Robotlarla oyna</button><button class="secondary" id="startInvite">Arkadaşını davet et</button>'+ (ready?'<button class="primary" id="startHumans">Arkadaşlarla başla</button>':'<p class="muted">Arkadaşların gelince BAŞLA düğmesinden oyunu başlatabilirsin.</p>')+'<button class="subtle" id="startCancel">Vazgeç</button></div>');
 const start=async autoBots=>{if(room?.id!==id)return;closeDialog();botPreference=autoBots;await doAction('start',{autoBots,pacedBots:true})};
 bind('startRobots',()=>start(true));bind('startHumans',()=>start(false));bind('startInvite',tableFriendsDialog);bind('startCancel',closeDialog);
}
async function tableFriendsDialog(){
 const id=room?.id;if(!id||room.type==='chat')return;
 try{
  const data=await req('social-list',{},false);if(room?.id!==id)return;
  const sent=new Set(data.invites.filter(i=>i.kind==='table'&&i.room_id===id&&i.sender===data.me&&i.status==='pending').map(i=>i.recipient));
  dialog('<h2>Arkadaşını masaya davet et</h2><div class="stack"><label for="tableFriendSearch">İsimle ara</label><input id="tableFriendSearch" placeholder="Arkadaşının adı"><div id="tableFriends" class="social-list"></div><p class="muted">Davet kabul edilince arkadaşın boş oyuncu koltuğuna doğrudan gelir.</p><button class="secondary" id="tableShareLink">Bağlantı ile paylaş</button><button class="primary" id="tableWaitFriends">Masaya dön</button></div>');
  const draw=()=>{
   if(!$('tableFriends'))return;
   const q=$('tableFriendSearch').value.trim().toLocaleLowerCase('tr');
   $('tableFriends').innerHTML=data.users.filter(u=>u.label.toLocaleLowerCase('tr').includes(q)).map(u=>'<div class="grant-row"><strong>'+esc(u.label)+'</strong><small class="muted">'+(u.online?'● Çevrim içi':'○ Çevrim dışı')+(u.dnd?' · Rahatsız etmeyin':'')+'</small><button class="secondary" data-table-invite="'+esc(u.id)+'" '+(u.dnd||sent.has(u.id)?'disabled':'')+'>'+(sent.has(u.id)?'Davet gönderildi':'Davet et')+'</button></div>').join('')||'<p class="muted">Üye bulunamadı.</p>';
   dc.querySelectorAll('[data-table-invite]').forEach(b=>b.onclick=async()=>{if(room?.id!==id)return;b.disabled=true;try{await req('social-send',{room:id,to:b.dataset.tableInvite,kind:'table',game:room.type},false);sent.add(b.dataset.tableInvite);toast('Davet gönderildi.');draw()}catch(e){error(e);b.disabled=false}});
  };
  draw();$('tableFriendSearch').oninput=draw;bind('tableWaitFriends',closeDialog);bind('tableShareLink',inviteDialog);
 }catch(e){error(e)}
}
async function answerInvitation(invite,answer){
 const direct=invite.kind==='table'&&answer==='accepted';
 if(direct&&busy){toast('Hamlen tamamlanınca tekrar dene.');return false}
 if(direct){busy=true;pollAbort?.abort()}
 const epoch=roomEpoch;
 try{
  const v=await req('social-answer',{invite:invite.id,answer},false);
  if(epoch!==roomEpoch||!access)return false;
  if(v.joined){
   const old=room?.id;
   if(old&&old!==v.joined.room.id){try{await req('leave',{},false)}catch(e){toast('Önceki masa bağlantısı kapatılıyor.')}await resetRoom()}
   else if(old!==v.joined.room.id){roomEpoch++;pollAbort?.abort();}
   token=v.joined.token;room=v.joined.room;connected=true;if(Number.isFinite(room.serverNow))tableClockOffset=Date.now()-room.serverNow;
   persistedSessionKey='';setSaved();syncGameMelody();syncTableMusic();afterJoin();syncVoice();toast('Arkadaşının masasına katıldın.');
   if($('tableInviteNotice'))$('tableInviteNotice').hidden=true;
  }else if(v.roomId){await switchRoom(v.roomId)}
  return true;
 }finally{if(direct)busy=false}
}
let tableInviteAnswering=false;
function showTableInvite(data){
 const notice=$('tableInviteNotice');if(!notice)return;
 const i=access&&data.invites.find(i=>i.kind==='table'&&i.recipient===data.me&&i.status==='pending');
 notice.hidden=!i;if(!i||tableInviteAnswering)return;
 notice.innerHTML='<strong>'+esc(i.label)+' seni '+esc(gameTitle(i.game))+' masasına davet ediyor.</strong>'+(room&&room.id!==i.room_id?'<small>Kabul edersen mevcut masadan ayrılırsın.</small>':'')+'<div class="row"><button id="acceptTableInvite" class="primary grow">Kabul et</button><button id="declineTableInvite" class="secondary grow">Reddet</button></div>';
 const respond=async answer=>{if(tableInviteAnswering)return;tableInviteAnswering=true;notice.querySelectorAll('button').forEach(b=>b.disabled=true);try{if(await answerInvitation(i,answer)){notice.hidden=true;data.invites=data.invites.filter(x=>x.id!==i.id)}}catch(e){error(e)}finally{tableInviteAnswering=false;showTableInvite(data)}};
 bind('acceptTableInvite',()=>respond('accepted'));bind('declineTableInvite',()=>respond('declined'));
}
function inviteDialog(){if(room.privateRoom){toast('Bu özel oda sadece davetli iki kişiye açık.');return}const u=shareURL(), invitation=room.type==='chat'?'Muhabbet Odasına davetlisin!':room.name+' masasına davetlisin!';dialog(`<h2>Arkadaşlarını davet et</h2><div class="stack"><p class="muted">Yalnızca platform sahibinin onayladığı üyeler katılabilir.</p><input id="shareLink" readonly value="${esc(u)}"><button class="primary" id="whatsapp">WhatsApp ile paylaş</button><button class="secondary" id="copyLink">Bağlantıyı kopyala</button>${navigator.share?'<button class="secondary" id="nativeShare">Paylaş</button>':''}<button class="subtle" id="closeInvite">Kapat</button></div>`);$('whatsapp').onclick=()=>window.open('https://wa.me/?text='+encodeURIComponent(clubTitle+' — '+invitation+' '+u),'_blank','noopener,noreferrer');$('copyLink').onclick=async()=>{try{await navigator.clipboard.writeText(u);toast('Davet bağlantısı kopyalandı.')}catch{$('shareLink').select();toast('Bağlantıyı seçip kopyalayabilirsin.')}};if($('nativeShare'))$('nativeShare').onclick=()=>navigator.share({title:clubTitle,text:invitation,url:u}).catch(()=>{});$('closeInvite').onclick=closeDialog}
function play(action){if(typeof sceneDealInProgress==='function'&&sceneDealInProgress(room,tab)&&['bid','bid-pass','calc-ready'].includes(action.kind))return;return doAction('play',{action})}
function bind(id,fn){let x=$(id);if(x)x.onclick=fn}
function bindRoom(){document.querySelectorAll('[data-personal-end]').forEach(b=>b.onclick=()=>{unlockEffects();if(!effectEnabledFor(b.dataset.personalEnd))return toast('Özel buton sesleri kapalı.');if(!customEffectPlay(b.dataset.personalEnd))toast('Ses hazırlanıyor; tekrar dokun.')});bindTavla();bind('pointsSettingsOpen',pointsDialog);bind('pointsYes',()=>doAction('points-vote',{accept:true}));bind('pointsNo',()=>doAction('points-vote',{accept:false}));bind('okeyLeaveTable',()=>returnToSalon());document.querySelectorAll('[data-report-member]').forEach(b=>b.onclick=()=>{const m=room.members.find(x=>x.id===b.dataset.reportMember);if(m)reportDialog(m.name,{member:m.id})});document.querySelectorAll('[data-music-message]').forEach(b=>b.onclick=()=>{const m=room.chat.find(x=>x.id===b.dataset.musicMessage);if(m?.music)playSharedMusic(m.music)});dc.querySelectorAll('[data-mute-peer]').forEach(()=>{});document.querySelectorAll('[data-mute-peer]').forEach(b=>b.onclick=()=>{let id=b.dataset.mutePeer;if(mutedPeers.has(id))mutedPeers.delete(id);else mutedPeers.add(id);if($('audio-'+id))$('audio-'+id).muted=mutedPeers.has(id);render()});bind('cardSort',()=>{cardSortMode=cardSortMode==='suit'?'trump':'suit';render()});bind('reactionOpen',reactionDialog);bind('gameSound',audioSettings);bind('turnPropose',()=>doAction(['classic','okey','batak','hoskin'].includes(room.type)?'turn-set':'turn-propose',{seconds:Number($('turnSeconds').value)}));bind('turnYes',()=>doAction('turn-vote',{accept:true}));bind('turnNo',()=>doAction('turn-vote',{accept:false}));bind('hoCalculate',()=>hoCalculationDialog());bind('hoDeclare',()=>play({kind:'declare'}));bind('hoTake',()=>play({kind:'bury-take'}));bind('hoConfirmBid',()=>play({kind:'confirm-bid'}));bind('hoRecalculate',()=>hoExchangeDialog());bind('hoBegin',()=>play({kind:'begin'}));bindHoBid();bind('hoAdjust',hoAdjustDialog);bind('start',startChoiceDialog);bind('rules',()=>dialog(`<h2>${gameTitle(room.type)} kuralları</h2><div class="stack"><p>${room.type==='tavla'?'İki oyuncu, 15 pul. Zar at, geçerli pulu ve hedef haneyi seç. Çift zar dört kez oynanır. Kırılan pul önce oyuna girer; iki rakip pul bulunan haneye gidilemez. Bütün pulları evine toplayınca dışarı al. İlk 15 pulu toplayan kazanır. Mars 2, katmerli mars 3 puan.':room.type==='hoskin'?('80 kâğıt, '+ (room.rules?.players===4?'4 oyuncu, 20’şer kâğıt, gömüsüz.':'3 oyuncu, 25’er kâğıt, 5 gömü.')+' As > Papaz > Kız > Vale > 10. İhale 550; '+(room.rules?.players===4?'kazanan koz seçer.':'kazanan gömüyü alır ve beş kâğıdı geri gömer.')+' Renge uy; normal renkte yükseltmek şart değil. Koz açıldıysa mümkünse yükselt. Koz varsa en yüksek koz, yoksa açılan rengin en büyük kâğıdı eli alır. Eşit güçte ilk atılan kazanır. Renk yoksa koz çak; koz da yoksa istediğini at. Dağıtımdan sonra herkes HESAPLA ile kendi beyanını inceler ve HAZIR der. Ardından ihale başlar. En yüksek teklif sahibi TAMAM der; herkes BAŞLA ile onaylar. Üç kişilik oyunda gömü bu onaylardan sonra ihale sahibine açılır; tüm 30 kâğıt hesap masasına yerleşir. İstemediğin beşini seç, kozu belirle ve HAZIRIM de. Koz seç ve ilk kâğıdını tek dokunuşla at. Grup başlığına çift dokunarak büyüt. Geri gömülen beş kâğıt puana dahil edilmez; son el 20 puan.'):room.type==='batak'?'Dört kişi, 52 kart. İhale 5 ile başlar. Oyuncular sırayla önceki teklifi yükseltir veya pas geçer. PAS yalnız o tur geçer. TAMAM diyen ihaleden çekilir. Herkes TAMAM dediğinde en yüksek teklif sahibi koz seçer. Herkes pas geçerse son oyuncuya 5 kalır; oyun sağdaki oyuncuya doğru ilerler. Açılan renge uyulur; o renkte masadaki en yüksek kâğıdı geçebilen bir kâğıt varsa onu oynamak zorunludur. Daha büyük yoksa aynı renk küçük kâğıt oynanır. Açılan renk elde yoksa koz atılır; varsa masadaki kozu geçmek zorunludur. Renk ve koz yoksa herhangi bir kâğıt oynanabilir. Alan oyuncu sonraki eli açar. Her alınan el maç hanesine 1 puan olarak eklenir; 9 veya 11 el sonunda sıralama açıklanır. İhaleyi tutturamayan ayrıca BATTI olarak gösterilir. Her oyuncunun aldığı el sayısı anında profilinde herkese görünür. Yalnızca bir geçerli kâğıt kaldığında sistem onu otomatik oynar. Birden fazla geçerli kâğıt varsa oyuncu kendisi seçer.':room.type==='classic'?'OKEY: dört oyuncu; 14 taş, başlayan oyuncuda 15. Aynı renkte ardışık en az üç taş veya aynı sayı farklı renklerden en az üç taş, yahut yedi çift ile bitirilir. Masaya seri açılmaz. Taş seçip çift dokunarak at; el tamamlanırsa otomatik bitir. Normal bitiş 2, çifte bitiş 4 puan; okey atarak bitiş iki kat puan.':'Dört kişi. Taş çek, SERİ AÇ veya ÇİFT AÇ düğmesine bas, sonra taş at. Çift açmak için aynı renk ve sayıdan en az beş ayrı geçerli çift gerekir (10 taş). Seriler en az üç ardışık aynı renk veya aynı sayı farklı renk taşlardan oluşur. Normal oyunda ilk seri açmada en az 101 gerekir. Katlamalı oyunda en yüksek açılıştan en az 1 puan fazla açılır. Eşin açtıysa 101 yeterlidir. Açtıktan sonra yeni grup oluşturabilir veya masadaki gruplara taş işleyebilirsin. İşler taş atmak 101 ceza puanı getirir; kırmızı kalp işler taşı gösterir. Son taşı atarak bitir. Açmayanlar 202, açanlar kalan taşları kadar ceza puanı alır.'}</p><p class="muted">Masa kurulurken seçilen oyun biçimi uygulanır.</p><button class="primary" id="closeRules">Tamam</button></div>`));if($('rules'))$('rules').addEventListener('click',()=>bind('closeRules',closeDialog));document.querySelectorAll('[data-bid-pass]').forEach(b=>b.onclick=()=>play({kind:'bid-pass'}));document.querySelectorAll('[data-bid]').forEach(b=>b.onclick=()=>play({kind:'bid',value:+b.dataset.bid}));document.querySelectorAll('[data-trump]').forEach(b=>b.onclick=()=>play({kind:'trump',value:+b.dataset.trump}));app.querySelectorAll('[data-card]').forEach(b=>b.onclick=()=>play({kind:'play',card:+b.dataset.card}));document.querySelectorAll('[data-select]').forEach(b=>b.onclick=()=>{if(performance.now()>=suppressTileClick)handleTileTap(+b.dataset.select)});document.querySelectorAll('[data-pile]').forEach(bindPilePointer);document.querySelectorAll('[data-rack-mode]').forEach(b=>b.onclick=()=>changeRackMode(b.dataset.rackMode));bind('classicFinish',()=>play({kind:'finish',card:selected[0]}));bind('undoRack',undoRack);document.querySelectorAll('[data-draw]').forEach(b=>b.onclick=()=>play({kind:'draw',source:b.dataset.draw}));bind('returnTile',()=>play({kind:'return'}));bind('discard',()=>play({kind:'discard',card:selected[0]}));bind('addGroup',()=>{groups.push([...selected]);selected=[];render()});bind('clearGroups',()=>{groups=[];selected=[];render()});bind('openSets',()=>submitOkeyOpening('sets'));bind('openPairs',()=>submitOkeyOpening('pairs'));bind('meld',()=>play({kind:'meld',cards:selected}));document.querySelectorAll('[data-extend]').forEach(b=>b.onclick=()=>play({kind:'extend',index:+b.dataset.extend,card:selected[0]}));document.querySelectorAll('[data-claim]').forEach(b=>b.onclick=()=>doAction('seat',{seat:+b.dataset.claim}));document.querySelectorAll('[data-spectator]').forEach(b=>b.onclick=()=>doAction('role',{member:b.dataset.spectator,role:'spectator'}));document.querySelectorAll('[data-assign]').forEach(b=>b.onclick=()=>doAction('role',{member:b.dataset.assign,role:'player',seat:+b.dataset.seat}));bind('leave',()=>dialog('<h2>Masadan ayrılsın mı?</h2><div class="stack"><p>Diğer katılımcılar masayı kullanmaya devam edebilir. Koltuğun boşalır.</p><button class="danger" id="confirmLeave">Ayrıl</button><button class="subtle" id="stay">Kal</button></div>'));if($('leave'))$('leave').addEventListener('click',()=>{bind('stay',closeDialog);bind('confirmLeave',async()=>{if(await doAction('leave')){closeDialog();await resetRoom();toast('Masadan ayrıldın.')}})});if($('chatForm'))$('chatForm').onsubmit=async e=>{e.preventDefault();let v=$('chatInput').value.trim();const target=tab==='table'&&room.type!=='chat'?tableTargetMember():null;if(v&&await doAction('chat',{text:target?'@'+target.name+' '+v:v})){if($('chatInput'))$('chatInput').value='';if($('chatList'))$('chatList').scrollTop=$('chatList').scrollHeight}};bind('chatExit',returnToSalon);bind('voiceToggle',toggleVoice);bind('muteToggle',()=>{muted=!muted;localStream?.getAudioTracks().forEach(t=>t.enabled=!muted);render()})}
// Pointer-based drag works for both touch and mouse without starting a second game action.
document.addEventListener('pointerdown',e=>{
 const tile=e.target.closest('.okey-rack [data-select]');if(!tile||e.button!==0)return;
 rackDrag={card:Number(tile.dataset.select),slot:Number(tile.dataset.rackSlot),x:e.clientX,y:e.clientY,pid:e.pointerId,room:room?.id,round:room?.game?.round,el:tile,ghost:null};
});
document.addEventListener('pointermove',e=>{
 const d=rackDrag;if(!d||d.pid!==e.pointerId)return;
 if(!d.ghost&&Math.hypot(e.clientX-d.x,e.clientY-d.y)>8){
  playEffect('tile-slide').catch(()=>{});d.ghost=d.el.cloneNode(true);d.ghost.removeAttribute('data-rack-slot');d.ghost.removeAttribute('data-select');d.ghost.classList.add('rack-drag-ghost');d.ghost.style.width=d.el.offsetWidth+'px';d.ghost.style.height=d.el.offsetHeight+'px';d.el.classList.add('drag-origin');document.body.append(d.ghost);
 }
 if(d.ghost){d.ghost.style.left=e.clientX+'px';d.ghost.style.top=e.clientY+'px';if(e.cancelable)e.preventDefault()}
},{passive:false});
function finishRackDrag(e,cancel=false){
 const d=rackDrag;if(!d||d.pid!==e.pointerId)return;rackDrag=null;if(!d.ghost)return;
 d.ghost.remove();d.el.classList.remove('drag-origin');suppressTileClick=performance.now()+400;lastOkeyTap=null;
 if(cancel||!room||d.room!==room.id||d.round!==room.game?.round||!room.game.hand.includes(d.card))return;
 const dest=document.elementFromPoint(e.clientX,e.clientY);
 if(dest?.closest('[data-pile="discard"]')){
  const g=room.game;if(g.turn===room.seat&&g.step==='discard'&&!groups.length){if(g.fromDiscard&&g.takenTile===d.card)play({kind:'return'});else if(g.type==='classic'||!g.fromDiscard)play({kind:'discard',card:d.card});else toast('Soldan aldığın taşı önce açarken kullan.')}else toast('Taş atma sıranı bekle.');return;
 }
 const target=dest?.closest('.okey-rack [data-rack-slot]');if(!target)return;
 const slots=[...document.querySelectorAll('.okey-rack [data-rack-slot]')].map(el=>el.dataset.select===undefined?null:Number(el.dataset.select));
 const from=slots.indexOf(d.card),to=Number(target.dataset.rackSlot);if(from<0||to<0||to>=slots.length||from===to)return;
 playEffect('tile-discard').catch(()=>{});rememberRack();[slots[from],slots[to]]=[slots[to],slots[from]];manualRack=slots;manualRackKey=room.id+':'+room.game.round+':'+room.game.type;selected=[];render();
}
document.addEventListener('pointerup',e=>finishRackDrag(e));
document.addEventListener('pointercancel',e=>finishRackDrag(e,true));
async function returnToSalon(gameType,hoMode='three'){
 if(!room||busy)return;
 const next=['classic','okey','batak','hoskin','tavla'].includes(gameType)?gameType:null;
 const leave=async()=>{closeDialog();if(await doAction('leave')){await resetRoom();if(next)createDialog(next,hoMode);else toast('Oyun salonuna döndün.')}};
 if(room.seat===null)return leave();
 dialog('<h2>'+(next?esc(gameTitle(next))+' oyununa geç':'Masadan ayrıl')+'</h2><p>Koltuğun boşalır. Diğer oyuncular devam edebilir.</p><div class="row"><button id="salonStay" class="secondary grow">Masada kal</button><button id="salonConfirm" class="primary grow">'+(next?'Oyuna geç':'Masadan ayrıl')+'</button></div>');
 bind('salonStay',closeDialog);bind('salonConfirm',leave);
}
async function resetRoom(){roomEpoch++;pollAbort?.abort();persistedSessionKey='';clearInterval(pollTimer);if(room)localStorage.removeItem(sessionKey(room.id));localStorage.removeItem('kahve.lastRoom');stopVoice();token='';room=null;syncTableMusic();history.replaceState(null,'','/');home()}
let localStream=null,muted=false,voiceStatus='',peers=new Map(),seenSignals=new Set(),voiceQueue=Promise.resolve();
function stopVoice(){stopSpeechMeter();for(const id of peers.keys())dropPeer(id);localStream?.getTracks().forEach(t=>t.stop());localStream=null;muted=false;voiceStatus='';seenSignals.clear()}
function dropPeer(id){let p=peers.get(id);if(p){p.pc.close();peers.delete(id)}$('audio-'+id)?.remove()}
async function toggleVoice(){if(!room)return;const epoch=roomEpoch;if(localStream){stopVoice();await doAction('voice',{enabled:false});render();return}try{if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw new Error('Bu tarayıcı sesli sohbeti desteklemiyor. Chrome’da aç.');const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});if(epoch!==roomEpoch||!room){stream.getTracks().forEach(t=>t.stop());return}localStream=stream;voiceStatus='Bağlantı kuruluyor…';if(!await doAction('voice',{enabled:true})){stopVoice();return}startSpeechMeter(stream);syncVoice();render()}catch(e){stopVoice();toast(e.name==='NotAllowedError'?'Mikrofon iznine izin vermelisin.':e.message)}}
async function signal(to,kind,data){try{await req('signal',{to,kind,data},false)}catch{}}
function makePeer(id){const epoch=roomEpoch;if(peers.has(id))return peers.get(id);const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});const p={pc,pending:[],offered:false};peers.set(id,p);localStream?.getTracks().forEach(t=>pc.addTrack(t,localStream));pc.onicecandidate=e=>{if(epoch===roomEpoch&&e.candidate)signal(id,'ice',e.candidate.toJSON())};pc.ontrack=e=>{if(epoch!==roomEpoch)return;let a=$('audio-'+id);if(!a){a=document.createElement('audio');a.id='audio-'+id;a.autoplay=true;a.setAttribute('playsinline','');$('audio').append(a)}a.muted=mutedPeers.has(id);a.srcObject=e.streams[0]||new MediaStream([e.track]);a.play().catch(()=>toast('Ses için ekrana dokun.'))};pc.onconnectionstatechange=()=>{if(epoch===roomEpoch&&room&&localStream){const all=[...peers.values()];let n=all.filter(x=>x.pc.connectionState==='connected').length;voiceStatus=n?n+' kişiye ses bağlantısı kuruldu.':all.some(x=>x.pc.connectionState==='failed')?'Doğrudan ses kurulamadı. Ağ aktarımı gerekebilir.':'Diğer kişilerin bağlantısı bekleniyor.';render()}};return p}
async function processVoice(){if(!localStream||!room)return;const epoch=roomEpoch;let members=room.members.filter(m=>m.id!==room.me&&m.voice&&m.online);for(const id of peers.keys())if(!members.some(m=>m.id===id))dropPeer(id);
 for(const m of members){if(epoch!==roomEpoch||!room||!localStream)return;let p=makePeer(m.id);if(room.me<m.id&&!p.offered){p.offered=true;try{let offer=await p.pc.createOffer();await p.pc.setLocalDescription(offer);if(epoch===roomEpoch)await signal(m.id,'offer',p.pc.localDescription.toJSON())}catch{}}}
 if(epoch!==roomEpoch||!room||!localStream)return;for(const s of room.signals){if(epoch!==roomEpoch||!localStream)return;if(seenSignals.has(s.id)||!members.some(m=>m.id===s.from))continue;seenSignals.add(s.id);let p=makePeer(s.from);try{if(s.kind==='ice'){if(p.pc.remoteDescription)await p.pc.addIceCandidate(s.data);else p.pending.push(s.data)}else{await p.pc.setRemoteDescription(s.data);for(const x of p.pending)await p.pc.addIceCandidate(x).catch(()=>{});p.pending=[];if(s.kind==='offer'){let answer=await p.pc.createAnswer();await p.pc.setLocalDescription(answer);if(epoch===roomEpoch)await signal(s.from,'answer',p.pc.localDescription.toJSON())}}}catch{}}
 if(!members.length)voiceStatus='Sesli sohbet açık; diğerleri bekleniyor.';
}
function syncVoice(){if(!room)return;let me=room.members.find(m=>m.id===room.me);if(me?.voice&&!localStream){voiceStatus='Ses için tekrar Sese katıl’a dokun.';return}if(!localStream)return;voiceQueue=voiceQueue.then(processVoice).catch(()=>{})}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;$('install').hidden=false});
const installed=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
$('install').hidden=installed();window.addEventListener('appinstalled',()=>{$('install').hidden=true;installEvent=null});
$('install').onclick=async()=>{if(installEvent){await installEvent.prompt();const result=await installEvent.userChoice;installEvent=null;$('install').hidden=result.outcome==='accepted';return;}const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);dialog('<h2>Telefonuna yükle</h2><p class="notice">'+(ios?'Safari → Paylaş → Ana Ekrana Ekle → Ekle.':'Chrome menüsü → Uygulamayı yükle veya Ana ekrana ekle.')+'</p><button id="installClose" class="primary">Tamam</button>');bind('installClose',closeDialog)}
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});

function formatDate(ms){return new Date(ms).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'short',timeStyle:'short'})}
const hoSuitNames=['Maça','Kupa','Karo','Sinek'];
function hoCalculationMarkup(analysis,trump,exchange=null){
 const plan=analysis.plans[trump],order=['Koz serisi','Aslar','Papazlar','Kızlar','Valeler','Koz evlisi','Evli','Pinik','Tam takım','Çift takım','Kelli takım','Takım'];
 const groups=[...plan.groups].sort((a,b)=>order.indexOf(a.name)-order.indexOf(b.name)).flatMap(g=>{
  if(['Evli','Koz evlisi','Pinik'].includes(g.name))return Array.from({length:g.count},(_,i)=>({...g,name:g.name==='Pinik'&&g.count>1?'Pinik '+(i+1)+' / '+g.count:g.name,count:1,points:g.name==='Pinik'?[40,260,300,3000][i]:g.points/g.count,cards:[...g.ids].reverse().map(id=>g.cards.filter(c=>c%20===id)[i])}));
  return [g];
 });
 const cell=g=>'<section class="ho-calc-cell '+(g.name==='Koz serisi'?'ho-calc-trump':'')+'"><div class="ho-calc-cell-head"><strong>' +esc(g.name==='Koz serisi'?'KOZ '+hoSuitNames[trump].toLocaleUpperCase('tr-TR'):g.name)+(g.count>1?' × '+g.count:'')+'</strong><b>'+g.points+' P</b></div>'+(g.name==='Koz serisi'?'':'<div class="ho-calc-cards">'+g.cards.map(c=>{const rank=['J','Q','K','10','A'][c%5],suit=['♠','♥','♦','♣'][Math.floor(c/5)%4],numeric=rank==='10';return '<span class="ho-calc-card '+([1,2].includes(Math.floor(c/5)%4)?'red ':'')+(numeric?'ho-calc-number':'')+'"><b>'+rank+'</b><span>'+suit+'\uFE0E</span>'+(numeric?'<b class="ho-calc-reverse">'+rank+'</b>':'')+'</span>'}).join('')+'</div>')+'</section>';
 const top='<div class="ho-calc-top"><div><h2>'+(exchange?'GÖMÜ SONRASI EL HESABI':'EL HESABI')+'</h2><p>En avantajlı koz: '+hoSuitNames[analysis.recommended]+(exchange?' · '+exchange.remaining+' kâğıt':'')+'</p></div><div class="ho-calc-total"><small>'+(exchange&&!exchange.valid?'GEÇİCİ TOPLAM':'TOPLAM')+'</small><strong>'+plan.points+' P</strong></div></div>';
 const choices='<div class="ho-calc-choices" aria-label="Kozu değiştir">'+analysis.plans.map(p=>'<button type="button" class="secondary '+(p.trump===trump?'chosen-trump':'')+'" data-ho-calc-trump="'+p.trump+'" aria-pressed="'+(p.trump===trump)+'">'+['♠','♥','♦','♣'][p.trump]+' '+hoSuitNames[p.trump]+'<small>'+p.points+' P</small></button>').join('')+'</div>';
 const grid='<div class="ho-calc-grid" data-group-count="'+groups.length+'">'+(groups.length?groups.map(cell).join(''):'<p>Bu koz ile puanlı kombinasyon yok.</p>')+'</div>';
 const footer=exchange?'<footer class="ho-calc-footer"><div class="row"><strong>'+exchange.count+'/5 gömü · '+exchange.remaining+'/25 el</strong><button class="primary grow" id="hoBury" '+(exchange.valid?'':'disabled')+'>✓ HAZIRIM</button></div></footer>':'<footer class="ho-calc-footer"><p>Ön hesap · Gömü ve kesin koz seçimi sonrasında beyan yeniden hesaplanır.</p><div class="row"><button class="secondary" id="hoCalcBack">Masaya dön</button><button class="primary grow" id="hoCalcReady">✓ HAZIR</button></div></footer>';
 return '<section id="hoCalculation" class="ho-calculation '+(exchange?'ho-recalc':'')+'">'+top+choices+(exchange?'<div class="ho-recalc-body" id="hoExchangeScroll">'+exchange.workspace+'<div class="ho-recalc-results"><h3>KALAN ELİN KOMBİNASYONLARI</h3>'+grid+'</div></div>':grid)+footer+'</section>';

}
function hoCalculationDialog(trump){
 const g=room?.game;if(g?.phase!=='prebid'||room.seat===null||g.calcReady[room.seat]||!g.analysis)return;
 const a=g.analysis;dialog(hoCalculationMarkup(a,trump??a.recommended));
 document.querySelectorAll('[data-ho-calc-trump]').forEach(b=>b.onclick=()=>hoCalculationDialog(+b.dataset.hoCalcTrump));
 bind('hoCalcBack',closeDialog);bind('hoCalcReady',async()=>{if(await play({kind:'calc-ready'}))closeDialog()});
}
function hoFinalRanking(g){
 const list=g.matchRanking||room.scores.map((score,seat)=>({score,seat})).sort((a,b)=>b.score-a.score||a.seat-b.seat).map((x,i)=>({...x,rank:i+1}));
 return '<section class="ho-final-ranking"><h3>🏆 OYUN SONU · '+room.rules.target+' hedefi</h3>'+list.map(x=>'<div><strong>'+x.rank+'. '+esc(room.seats[x.seat]?.name||'Oyuncu')+(x.partner!==undefined?' & '+esc(room.seats[x.partner]?.name||'Oyuncu'):'')+'</strong><b>'+x.score+' P</b></div>').join('')+'</section>';
}
function hoSettings(mode='three'){return '<section class="panel stack"><h3>HOŞKİN · '+hoModeLabel(mode)+'</h3><p>'+(mode==='three'?'25’er kâğıt, 5 kapalı gömü.':'20’şer kâğıt, gömüsüz.'+(mode==='teams'?' Karşılıklı oyuncular eş, puanları ortak.':''))+' İhale 550’den başlar, 10’ar artar.</p>'+choiceTabs('hoTarget','Final puanı',[3550,4550,5550],4550,'')+'<label class="check-line"><input id="hoNoTrick" type="checkbox" checked> Hiç el alamayana beyan puanı yazma</label></section>'}
function hoText(c){return ['♠','♥','♦','♣'][Math.floor(c/5)%4]+['J','Q','K','10','A'][c%5]}
function hoCard(c,click=false,disabled=false){const s=['♠','♥','♦','♣'][Math.floor(c/5)%4],r=['J','Q','K','10','A'][c%5];return `<button type="button" class="playing-card ${s==='♥'||s==='♦'?'red':''}" ${click?'data-card="'+c+'"':''} ${disabled?'disabled':''} aria-label="${r} ${s}">${faceMarkup(r,s)}</button>`}
// After taking the burial all 30 cards are in the hand. Only selected cards enter the draft tray.
let hoTrayDraft=null,hoTrayKey='',hoTrumpDraft=null,hoExchangeOpenedKey='';
function hoExchangeTray(g){
 const key=room.id+':'+g.round+':'+g.actions+':'+room.seat;
 if(hoTrayKey!==key){hoTrayKey=key;hoTrayDraft=[];hoTrumpDraft=null}
 return hoTrayDraft;
}
function hoMoveExchange(c){
 const g=room?.game;if(busy||g?.phase!=='bury-select'||room.seat!==g.bidder||!g.hand.includes(c))return false;
 const tray=hoExchangeTray(g);if(tray.length===5&&!tray.includes(c))return false;
 hoTrayDraft=tray.includes(c)?tray.filter(x=>x!==c):[...tray,c];return true;
}
function hoExchangePlan(g){
 const tray=hoExchangeTray(g),hand=g.hand.filter(c=>!tray.includes(c)),analysis=hoAnalysis(hand);
 return {tray,hand,analysis,trump:hoTrumpDraft??analysis.recommended,valid:tray.length===5&&hand.length===25};
}
function bindHoExchangeDrag(){
 const tray=$('hoExchangeTray'),hand=$('hoExchangeHand');if(!tray||!hand)return;
 document.querySelectorAll('[data-ho-exchange]').forEach(b=>{
  const c=+b.dataset.hoExchange;b.onclick=()=>{if(hoMoveExchange(c))hoExchangeDialog();else if(!busy)toast('Gömüde en fazla beş kâğıt olabilir.')};
  b.draggable=true;b.ondragstart=e=>{e.dataTransfer.setData('text/plain',String(c));e.dataTransfer.effectAllowed='move'};
 });
 for(const [zone,toTray] of [[tray,true],[hand,false]]){
  zone.ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='move';zone.classList.add('ho-drop-target')};
  zone.ondragleave=()=>zone.classList.remove('ho-drop-target');
  zone.ondrop=e=>{e.preventDefault();zone.classList.remove('ho-drop-target');const raw=e.dataTransfer.getData('text/plain');if(!/^\d+$/.test(raw))return;const c=+raw;if(hoExchangeTray(room.game).includes(c)!==toTray&&hoMoveExchange(c))hoExchangeDialog()};
 }
}
function hoExchangeDialog(){
 const g=room?.game;if(g?.type!=='hoskin'||g.phase!=='bury-select'||g.bidder!==room.seat)return;
 hoExchangeTray(g);hoExchangeOpenedKey=hoTrayKey;
 const scroll=$('hoExchangeScroll')?.scrollTop||0,selectScroll=$('hoExchangeSelect')?.scrollTop||0,resultScroll=document.querySelector('.ho-recalc .ho-calc-grid')?.scrollTop||0;
 dialog(hoExchangeView(g));
 if($('hoExchangeScroll'))$('hoExchangeScroll').scrollTop=scroll;
 if($('hoExchangeSelect'))$('hoExchangeSelect').scrollTop=selectScroll;
 const grid=document.querySelector('.ho-recalc .ho-calc-grid');if(grid)grid.scrollTop=resultScroll;
 document.querySelectorAll('[data-ho-calc-trump]').forEach(b=>b.onclick=()=>{hoTrumpDraft=+b.dataset.hoCalcTrump;hoExchangeDialog()});
 bind('hoAutoTrump',()=>{hoTrumpDraft=null;hoExchangeDialog()});
 bind('hoResetExchange',()=>{hoTrayDraft=[];hoTrumpDraft=null;hoExchangeDialog()});
 bind('hoOriginalExchange',()=>{hoTrayDraft=[...(g.exchangeCards||[])];hoExchangeDialog()});
 bind('hoBury',async()=>{const plan=hoExchangePlan(room.game);if(plan.valid&&await play({kind:'bury',cards:[...plan.tray],trump:plan.trump}))closeDialog()});
 bindHoExchangeDrag();
}
function hoMaybeExchangeDialog(){
 const g=room?.game,active=tab==='table'&&g?.type==='hoskin'&&g.phase==='bury-select'&&room.seat===g.bidder;
 if(!active){if(dlg.open&&document.querySelector('.ho-recalc'))closeDialog();return;}
 hoExchangeTray(g);if(hoExchangeOpenedKey!==hoTrayKey&&!dlg.open)hoExchangeDialog();
}
function hoBurialCenter(g,me){
 if(g.rules?.players===4)return '';
 const owner=me!==null&&me===g.bidder,unlocked=g.phase==='bury-take'&&owner;
 if(g.phase==='bury-select')return '<div class="ho-burial private-burial"><strong>GÖMÜ</strong> · '+(owner?'Hesap masanda 5 kâğıt seç':'İhale sahibinin özel değişim alanında')+'</div>';
 if(unlocked)return '<button type="button" class="ho-burial ho-burial-unlocked" id="hoTake"><span class="ho-burial-icon">🔓</span><strong>GÖMÜ · 5 kâğıt</strong><small>Dokun, kendi alanında aç</small></button>';
 const locked=['prebid','bid','bid-confirm','start-confirm','bury-take'].includes(g.phase);
 return '<div class="ho-burial"><strong>'+(locked?'🔒 GÖMÜ':'GÖMÜ')+'</strong> · '+(g.burialCount??0)+' kâğıt'+(locked?' · Kilitli':g.phase==='done'&&g.burial?' · '+g.burial.map(hoText).join(' '):' · Kapalı')+'</div>';
}
function hoExchangeView(g){
 const {tray,hand,analysis,trump,valid}=hoExchangePlan(g),original=g.exchangeCards||[],unchanged=tray.length===5&&original.every(c=>tray.includes(c));
 const moveCard=(c,inTray)=>hoCard(c).replace('class="playing-card','data-ho-exchange="'+c+'" title="'+(inTray?'Eline al':'Gömüye gönder')+'" class="playing-card '+(original.includes(c)?'ho-original-card ':''));
 const workspace='<section id="hoExchangeSelect" class="ho-exchange ho-recalc-select" aria-label="Gömü seçimi"><div class="ho-exchange-head"><strong>GÖMÜYE GÖNDER</strong><b class="'+(valid?'ho-exchange-valid':'ho-exchange-pending')+'">'+tray.length+' / 5</b></div><div id="hoExchangeTray" class="ho-exchange-tray '+(valid?'exchange-ready':'')+'">'+tray.map(c=>moveCard(c,true)).join('')+Array.from({length:5-tray.length},()=>'<span class="ho-exchange-slot" aria-label="Boş gömü yuvası"></span>').join('')+'</div><div class="ho-exchange-head"><strong>ELİN · '+hand.length+' kâğıt</strong><small>İstemediğin 5 kâğıda dokun</small></div><div id="hoExchangeHand" class="ho-exchange-suits">'+sortedCardGroups({...g,hand}).map(x=>'<div class="ho-exchange-suit"><span class="suit-caption '+([1,2].includes(x.suit)?'red-suit':'')+'">'+['♠ Maça','♥ Kupa','♦ Karo','♣ Sinek'][x.suit]+' · '+x.cards.length+'</span><div class="ho-exchange-hand">'+x.cards.map(c=>moveCard(c,false)).join('')+'</div></div>').join('')+'</div><div class="ho-recalc-actions"><button class="secondary" id="hoResetExchange" '+(!tray.length?'disabled':'')+'>Seçimi temizle</button><button class="secondary" id="hoOriginalExchange" '+(unchanged?'disabled':'')+'>Eski gömüyü seç</button><button class="secondary" id="hoAutoTrump" '+(hoTrumpDraft===null?'disabled':'')+'>En iyi koz</button></div></section>';
 return hoCalculationMarkup(analysis,trump,{workspace,valid,count:tray.length,remaining:hand.length});
}
// Keep a draft only for the same auction turn; never send a stale or malformed bid.
let hoBidDraft=null;
function hoBidKey(r){
 const g=r?.game;
 return g?.type==='hoskin'&&g.phase==='bid'&&g.turn===r.seat&&r.seat!==null? [r.id,g.round,g.actions,g.turn,g.bid].join(':'):'';
}
function hoBidMarkup(g){
 const min=Math.max(g.rules.minBid,g.bid+g.rules.step),key=hoBidKey(room),step=g.rules.step;
 
 const pass='<button type="button" class="secondary" data-bid-pass '+(g.bid===0?'disabled':'')+' title="Yalnız bu tur geç">PAS</button>';
 if(min>9990)return '<div class="ho-bid-form"><strong>En yüksek ihale sınırına ulaşıldı.</strong>'+pass+'<button type="button" class="secondary" data-bid="0" title="İhaleden kesin çık (YOKUM)">'+'TAMAM'+'</button></div>';
 const value=hoBidDraft?.key===key?hoBidDraft.value:String(min);
 return '<form id="hoBidForm" class="ho-bid-form" novalidate><label for="hoBidValue">İhale teklifi · En az '+min+'</label><div class="ho-bid-entry"><button type="button" class="secondary" id="hoBidMinus" aria-label="'+step+' azalt">−'+step+'</button><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="4" enterkeyhint="done" id="hoBidValue" data-bid-key="'+esc(key)+'" value="'+esc(value)+'" aria-label="İhale tutarı"><button type="button" class="secondary" id="hoBidPlus" aria-label="'+step+' artır">+'+step+'</button></div><div class="ho-bid-actions"><button type="submit" class="primary" id="hoBid">'+(g.bid===0?'TEKLİF VER':'ARTIR')+'</button>'+pass+'<button type="button" class="secondary" data-bid="0" '+(g.bid===0?'disabled':'')+' title="İhaleden kesin çık (YOKUM)">'+ 'TAMAM'+'</button></div><div id="hoBidError" class="error" role="status" hidden></div></form>';
}
function validHoBid(raw,g){
 const min=Math.max(g.rules.minBid,g.bid+g.rules.step),n=Number(raw);
 return /^[0-9]+$/.test(raw)&&Number.isInteger(n)&&n>=min&&n<=9990&&(n-g.rules.minBid)%g.rules.step===0;
}
function bindHoBid(){
 const form=$('hoBidForm'),input=$('hoBidValue');if(!form||!input)return;
 const key=input.dataset.bidKey;
 const remember=()=>{input.value=input.value.replace(/[^0-9]/g,'').slice(0,4);hoBidDraft={key,value:input.value};$('hoBidError').hidden=true;};
 input.oninput=remember;
 const adjust=dir=>{const g=room?.game;if(hoBidKey(room)!==key)return;const min=Math.max(g.rules.minBid,g.bid+g.rules.step),step=g.rules.step;const n=validHoBid(input.value,g)?Number(input.value)+dir*step:min;input.value=String(Math.min(9990,Math.max(min,n)));remember();};
 bind('hoBidMinus',()=>adjust(-1));bind('hoBidPlus',()=>adjust(1));
 form.onsubmit=e=>{e.preventDefault();const g=room?.game;if(hoBidKey(room)!==key||busy)return;if(!validHoBid(input.value,g)){const error=$('hoBidError');error.textContent='En az '+Math.max(g.rules.minBid,g.bid+g.rules.step)+'; '+g.rules.step+' puanlık artışlarla teklif ver.';error.hidden=false;input.focus();return;}play({kind:'bid',value:Number(input.value)});};
}
function hoControls(g){const your=g.turn===room.seat;let ctrl='';
 if(g.phase==='prebid'){const ready=g.calcReady[room.seat];return '<div class="ho-ready-panel"><strong>İhale öncesi el hesabı</strong><span>'+g.calcReady.filter(Boolean).length+' / '+g.calcReady.length+' hazır</span><button class="primary wide" id="hoCalculate" '+(ready?'disabled':'')+'>'+(ready?'✓ HAZIRSIN · Diğerlerini bekle':'HESAPLA')+'</button></div>'+cardHand(g);}

 
 if(g.phase==='bid-confirm')ctrl=your?'<div class="notice">En yüksek teklif senin: <strong>'+g.bid+'</strong>. İhaleyi kesinleştir.</div><button class="primary wide" id="hoConfirmBid">✓ TAMAM · '+g.bid+'</button>':'<div class="notice">'+esc(room.seats[g.bidder]?.name||'İhale sahibi')+' '+g.bid+' teklifini kesinleştiriyor.</div>';
 if(g.phase==='start-confirm'){const ready=g.startReady?.[room.seat];ctrl='<div class="ho-ready-panel"><strong>İhale '+g.bid+' ile tamamlandı.</strong><span>'+g.startReady.filter(Boolean).length+' / '+g.startReady.length+' oyuncu hazır</span><button class="primary wide" id="hoBegin" '+(ready?'disabled':'')+'>'+(ready?'✓ HAZIRSIN':'BAŞLA')+'</button></div>';}
 if(g.phase==='bury-take')ctrl=your?'<p class="notice">Gömü açıldı. Masanın ortasındaki GÖMÜ düğmesine dokunarak kendi alanına al.</p>':'<p class="notice">İhale sahibi gömüyü alıp yeniden hesaplayacak.</p>';
 if(your&&g.phase==='bury-select')return '<div class="ho-ready-panel"><strong>Gömü eline katıldı · 30 kâğıt</strong><button class="primary wide" id="hoRecalculate">YENİDEN HESAPLA</button></div>';
 if(your&&g.phase==='trump')ctrl='<label>Kozunu seç</label><div class="row wrap">'+['♠ Maça','♥ Kupa','♦ Karo','♣ Sinek'].map((v,i)=>'<button class="secondary grow" data-trump="'+i+'">'+v+'</button>').join('')+'</div>';
 if(your&&g.phase==='ready')ctrl='<button class="primary wide" id="hoBegin">BAŞLA</button>';
 if(g.phase==='meld'){let own=g.meldDetails[room.seat];ctrl='<div class="notice">Beyan: '+(g.meldPoints[room.seat]??0)+' puan'+(own.length?' · '+own.map(x=>esc(x.name)+' '+x.points).join(' / '):'')+'</div>'+(your?'<button class="primary" id="hoDeclare">Beyanı onayla</button>':'')}
 if(g.phase==='play'&&your&&g.won.every(n=>n===0)&&!g.trick.length&&g.bidder===room.seat)ctrl='<p class="notice">İlk kâğıdına tek dokunarak oyunu başlat. Grubu büyütmek için başlığına çift dokun.</p>';
 return g.phase==='play'?cardHand(g):ctrl+cardHand(g)+(g.phase==='start-confirm'?'':'<p class="muted">'+(your?'Sıra sende.':'Diğer oyuncunun hamlesi bekleniyor.')+'</p>')}
function hoScorePanel(g,own){let r=g?.rules||room.rules||{};return `<section class="panel stack"><h3>HOŞKİN · ${r.teams?'Eşli':'Eşsiz'}</h3><p class="muted">İhale ${r.minBid} · Artış ${r.step} · Hedef ${r.target} · ${r.follow==='free'?'Serbest oyun':r.follow==='follow'?'Renk ve koz':'Koz büyütme'}</p>${g?`<table class="stats"><thead><tr><th>Oyuncu</th><th>Beyan</th><th>Kart</th><th>El</th><th>Toplam</th></tr></thead><tbody>${room.seats.map((m,i)=>`<tr><td>${esc(m?.name||'Boş')}${r.teams?' · T'+(i%2+1):''}</td><td>${g.meldPoints[i]??'—'}</td><td>${g.cardPoints[i]}</td><td>${g.delta?.[i]??'—'}</td><td>${room.scores[i]}</td></tr>`).join('')}</tbody></table>${g.matchWinner!==undefined?hoFinalRanking(g):''}${own&&g.phase==='done'?'<button class="secondary" id="hoAdjust">El puanını düzelt</button>':''}`:'<p class="muted">Kurallar masa kurulurken belirlendi.</p>'}</section>`}
function hoAdjustDialog(){let g=room.game;dialog('<h2>El puanını düzelt</h2><form class="stack" id="hoAdjustForm">'+room.seats.map((m,i)=>'<label for="hoScore'+i+'">'+esc(m?.name||'Koltuk '+(i+1))+'</label><input type="number" id="hoScore'+i+'" min="-20000" max="20000" value="'+g.delta[i]+'" required>').join('')+'<p class="muted">Eşli oyunda eşlerin puanı aynı olmalıdır. Değişiklik tüm oyunculara yansır.</p><button class="primary">Kaydet</button><button type="button" class="subtle" id="cancelAdjustment">Vazgeç</button></form>');bind('cancelAdjustment',closeDialog);$('hoAdjustForm').onsubmit=async e=>{e.preventDefault();if(await doAction('ho-adjust',{delta:room.seats.map((_,i)=>+$('hoScore'+i).value)}))closeDialog()}}
function gate(message='',mode='login'){if($('tableInviteNotice'))$('tableInviteNotice').hidden=true;$('gameMelody').pause();document.body.classList.remove('gaming','chat-room-active');$('clubMenu').hidden=true;clearInterval(socialTimer);
 clearInterval(lobbyTimer);room=null;syncTableMusic();syncGameMelody();document.querySelector('nav.bottom')?.remove();$('admin').hidden=!management;$('admin').onclick=adminPanel;
 let pending=membership?.status==='pending',closed=['removed','rejected'].includes(membership?.status);
 app.innerHTML=`<section class="hero"><div class="eyebrow">Özel oyun kulübü</div><h1>${esc(clubTitle)}</h1><p class="muted">Arkadaşlarınla oyun oyna, sohbet et.</p></section>
 <section class="panel stack">${pending?`<h2>Onay bekleniyor</h2><p>Başvurun alındı, ${esc(membership.label)}. Kulüp yönetimi numaranı arayıp seni doğruladıktan sonra giriş yapabilirsin.</p><div class="verify-code"><small>Telefon görüşmesinde söyleyeceğin teyit kodu</small><strong>${esc(membership.confirmCode)}</strong></div><button class="primary" id="checkMembership">Onay durumunu kontrol et</button><button class="subtle" id="memberLogout">Oturumu kapat</button>`:closed?`<h2>Üyelik aktif değil</h2><p>${membership.status==='rejected'?'Başvurun onaylanmadı.':'Kulüp sahibi üyeliğini kaldırdı.'} Kulüp sahibiyle görüşebilirsin.</p><button class="secondary" id="memberLogout">Oturumu kapat</button>`:`<div class="row"><button class="${mode==='login'?'primary':'secondary'} grow" id="showLogin">Giriş yap</button><button class="${mode==='register'?'primary':'secondary'} grow" id="showRegister">Üye ol</button></div><h2>${mode==='register'?'Üyelik başvurusu':'Üye girişi'}</h2><form id="memberForm" class="stack">${mode==='register'?'<label for="memberName">Adın ve soyadın</label><input id="memberName" maxlength="32" autocomplete="name" required>':''}<label for="memberPhone">Telefon numaran</label><input id="memberPhone" type="tel" autocomplete="tel" placeholder="+90 5XX XXX XX XX" required><label for="memberPassword">Şifren</label><input id="memberPassword" type="password" autocomplete="${mode==='register'?'new-password':'current-password'}" minlength="8" maxlength="128" required>${mode==='register'?'<p class="muted">Telefon numaran yalnızca yetkili yönetim ekranında görünür. Kulüp yönetimi seni arayıp onaylayacak.</p><label class="check-line"><input id="memberConsent" type="checkbox" required> Numaramın üyelik doğrulamasında kullanılmasını kabul ediyorum.</label>':'<p class="muted">İlk kez katılıyorsan Üye ol seçeneğini kullan.</p>'}<button class="primary">${mode==='register'?'Başvuruyu gönder':'Giriş yap'}</button></form>`}
 <div class="error" id="accessError">${esc(message)}</div><button id="managementLogin" class="subtle wide">${management?'Üyelik yönetimi':'Üye yöneticisi girişi'}</button><a class="secondary wide owner-link" href="/signin-with-chatgpt?return_to=${encodeURIComponent(location.pathname+location.search)}" target="_top">Platform sahibi girişi</a></section>`;
 bind('managementLogin',()=>management?adminPanel():managementLogin());bind('showRegister',()=>gate('','register'));bind('showLogin',()=>gate('','login'));bind('memberLogout',logoutMember);bind('checkMembership',boot);
 if($('memberForm'))$('memberForm').onsubmit=async e=>{e.preventDefault();let btn=e.submitter;btn.disabled=true;try{let out=await req(mode==='register'?'access-register':'access-login',{phone:$('memberPhone').value,password:$('memberPassword').value,label:$('memberName')?.value,consent:$('memberConsent')?.checked},false);access=out.access;membership=out.membership;if(access)startApp();else gate()}catch(e){$('accessError').textContent=e.message;btn.disabled=false}};
}
async function logoutMember(){if(room){try{await req('leave',{},false)}catch{}}try{await req('social-offline',{},false)}catch{}try{if(managementPass)await req('access-management-logout',{},false)}catch{}try{await req('access-logout',{},false)}catch{}management=false;managementPass='';localStorage.removeItem('kahve.managementPass');membership=null;await lockAccess('')}
async function lockAccess(msg){personalLoadSerial++;myPersonalEffects=[];personalBuffers.clear();urlRoom=null;roomEpoch++;clearInterval(socialTimer);$('clubMenu').hidden=true;releaseMusic();clearInterval(lobbyTimer);clearInterval(pollTimer);stopVoice();if(room)localStorage.removeItem(sessionKey(room.id));localStorage.removeItem('kahve.lastRoom');history.replaceState(null,'','/');access=null;membership=null;socialData=null;selectedMusicLink=DEFAULT_MUSIC_URL;musicName=DEFAULT_MUSIC_NAME;musicMessage='';accessPass='';localStorage.removeItem('kahve.accessPass');token='';closeDialog();gate(msg)}
function managementLogin(){dialog(`<h2>Üye yöneticisi girişi</h2><form id="managementLoginForm" class="stack"><p class="muted">Platform sahibinin sana verdiği ayrı yönetim şifresini gir.</p><label for="managementPassword">Yönetim şifresi</label><input id="managementPassword" type="password" autocomplete="current-password" required minlength="12" maxlength="128"><button class="primary">Yönetime gir</button><div class="error" id="managementError"></div><button type="button" id="cancelManagement" class="subtle">Vazgeç</button></form>`);bind('cancelManagement',closeDialog);$('managementLoginForm').onsubmit=async e=>{e.preventDefault();let b=e.submitter;b.disabled=true;try{await req('access-management-login',{password:$('managementPassword').value},false);$('admin').hidden=false;$('admin').onclick=adminPanel;closeDialog();adminPanel()}catch(e){$('managementError').textContent=e.message;b.disabled=false}}}
async function managementLogout(){try{await req('access-management-logout',{},false)}catch{}management=false;managementPass='';localStorage.removeItem('kahve.managementPass');$('admin').hidden=access?.kind!=='owner';closeDialog();if(!access)gate()}
async function adminPanel(){
 if(access?.kind!=='owner'&&!management){managementLogin();return}try{const out=await req('admin-list',{},false),pending=out.members.filter(m=>m.status==='pending'),active=out.members.filter(m=>m.status==='active'),closed=out.members.filter(m=>['rejected','removed'].includes(m.status));
 const row=(m)=>`<div class="grant-row"><div><strong>${esc(m.label)}</strong><p class="muted">${esc(m.phone)} · ${{pending:'Onay bekliyor',active:'Onaylı',removed:'Çıkarıldı',rejected:'Reddedildi'}[m.status]}</p></div><div class="row wrap">${m.status==='pending'?'<a class="secondary call-link" href="tel:'+esc(m.phone)+'">Telefonla ara</a><button class="primary" data-approve="'+m.id+'">Onayla</button><button class="danger" data-reject="'+m.id+'">Reddet</button>':m.status==='active'?'<button class="danger" data-remove="'+m.id+'">Üyelikten çıkar</button>':'<button class="subtle" data-delete="'+m.id+'">Kaydı sil</button>'}</div></div>`;
 dialog(`<h2>${out.owner?'Platform yönetimi':'Üyelik yönetimi'}</h2><div class="stack">${out.owner?`<form id="clubNameForm" class="stack"><label for="clubNameInput">Kulübün adı</label><input id="clubNameInput" maxlength="40" minlength="2" value="${esc(out.clubName)}" required><button class="primary">Adı kaydet</button></form><form class="stack" id="managementSet"><h3>Üye yöneticisi şifresi</h3><p class="muted">${out.managementEnabled?'Yönetici şifresi etkin. Değiştirdiğinde eski yönetici oturumu kapanır.':'Henüz yönetici şifresi belirlenmedi.'} Bu şifre yalnızca üye onayı, çıkarma, silme ve şikâyet inceleme yetkisi verir.</p><label for="newManagementPassword">Yeni yönetim şifresi (en az 12 karakter)</label><input type="password" id="newManagementPassword" autocomplete="new-password" minlength="12" maxlength="128" required><button class="primary">Yönetim şifresini kaydet</button></form>${out.managementEnabled?'<button class="danger" id="disableManagement">Yönetici erişimini kapat</button>':''}`:'<p class="muted">Üyeleri onaylama, reddetme, çıkarma, silme ve şikâyet inceleme yetkin var. Platform ayarları sahibine aittir.</p>'}<div class="row wrap"><button id="manageReports" class="secondary">Şikâyetleri incele</button>${out.owner?'<button class="secondary" id="manageAnnouncements">Duyuruları yönet</button>':''}</div><h3>Bekleyen başvurular · ${pending.length}</h3><p class="muted">Kişiyi telefonundan ara ve ekrandaki teyit kodunu sor; ardından onayla.</p><div class="grant-list">${pending.length?pending.map(row).join(''):'<p class="muted">Bekleyen başvuru yok.</p>'}</div><h3>Onaylı üyeler · ${active.length}</h3><div class="grant-list">${active.length?active.map(row).join(''):'<p class="muted">Henüz onaylı üye yok.</p>'}</div>${closed.length?'<h3>Kaldırılan veya reddedilen üyeler</h3><div class="grant-list">'+closed.map(row).join('')+'</div>':''}<button class="secondary" id="shareClub">Üyelik bağlantısını WhatsApp ile paylaş</button><button class="subtle" id="closeAdmin">Kapat</button>${out.owner?'<a class="owner-link muted" href="/signout-with-chatgpt?return_to=%2F" target="_top">Sahip oturumunu kapat</a>':'<button class="subtle" id="managementLogout">Yönetim oturumunu kapat</button>'}</div>`);
 bind('closeAdmin',closeDialog);bind('manageReports',adminReports);bind('manageAnnouncements',adminAnnouncements);bind('shareClub',()=>window.open('https://wa.me/?text='+encodeURIComponent(clubTitle+' üyelik başvurusu: '+location.origin+'/'),'_blank','noopener,noreferrer'));
 if($('clubNameForm'))$('clubNameForm').onsubmit=async e=>{e.preventDefault();try{await req('admin-name',{name:$('clubNameInput').value},false);toast('Kulüp adı güncellendi.')}catch(e){error(e)}};
 bind('managementLogout',managementLogout);if($('managementSet'))$('managementSet').onsubmit=async e=>{e.preventDefault();try{await req('admin-management-set',{password:$('newManagementPassword').value},false);$('newManagementPassword').value='';toast('Yönetim şifresi kaydedildi.');closeDialog();adminPanel()}catch(e){error(e)}};bind('disableManagement',async()=>{if(!confirm('Üye yöneticisinin erişimi kapatılsın mı?'))return;try{await req('admin-management-disable',{},false);closeDialog();adminPanel()}catch(e){error(e)}});
 const update=async(act,id,extra={})=>{try{await req(act,{id,...extra},false);closeDialog();adminPanel()}catch(e){error(e)}};
 document.querySelectorAll('[data-approve]').forEach(b=>b.onclick=()=>{let code=prompt('Telefonla konuştuğun kişinin ekrandaki 6 karakterli teyit kodu:');if(code!==null)update('admin-approve',b.dataset.approve,{confirmCode:code})});
 document.querySelectorAll('[data-reject]').forEach(b=>b.onclick=()=>{if(confirm('Başvuruyu reddetmek istiyor musun?'))update('admin-reject',b.dataset.reject)});
 document.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{if(confirm('Bu üyenin oyun ve sohbet erişimini kapatmak istiyor musun?'))update('admin-revoke',b.dataset.remove)});
 document.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{if(confirm('Kayıt silinsin mi? Kişi yeniden başvuru yapabilir.'))update('admin-delete',b.dataset.delete)});
 }catch(e){if(e.status===403&&access?.kind!=='owner'){management=false;managementPass='';localStorage.removeItem('kahve.managementPass');$('admin').hidden=true;closeDialog();managementLogin()}else error(e)}
}
function startApp(){loadMyEffects();urlRoom=new URLSearchParams(location.search).get('room');membership=null;$('clubMenu').hidden=false;bind('clubMenu',clubMenu);clearInterval(socialTimer);refreshSocial();socialTimer=setInterval(refreshSocial,7000);document.querySelector('.brand').onclick=e=>{if(room){e.preventDefault();returnToSalon()}};$('admin').hidden=access.kind!=='owner'&&!management;$('admin').onclick=adminPanel;home();if(urlRoom&&/^[a-f0-9]{24}$/i.test(urlRoom)){let saved=getSaved(urlRoom);if(saved){token=saved.token;req('state',{room:urlRoom,token}).then(afterJoin).catch(()=>{token='';localStorage.removeItem(sessionKey(urlRoom));joinPrompt(urlRoom)})}else joinPrompt(urlRoom)}}
async function boot(){app.innerHTML='<p class="muted">Erişim kontrol ediliyor…</p>';try{let out=await req('access-status',{},false);access=out.access;membership=out.membership||null;if(access){startApp()}else{if(!membership){localStorage.removeItem('kahve.accessPass');accessPass=''}gate()}}catch(e){gate('Sunucuya ulaşılamadı. Tekrar dene.')}}

const mutedPeers=new Set();let meterContext=null,meterTimer=null,meterReport=null,speechPending=0;
function startSpeechMeter(stream){stopSpeechMeter();const C=window.AudioContext||window.webkitAudioContext;if(!C)return;try{meterContext=new C();meterContext.resume().catch(()=>{});const analyser=meterContext.createAnalyser();analyser.fftSize=512;meterContext.createMediaStreamSource(stream).connect(analyser);let samples=new Float32Array(analyser.fftSize);meterTimer=setInterval(()=>{if(!localStream||muted||!stream.getAudioTracks().some(t=>t.enabled))return;analyser.getFloatTimeDomainData(samples);let rms=Math.sqrt(samples.reduce((sum,v)=>sum+v*v,0)/samples.length);if(rms>0.025)speechPending+=200;},200);meterReport=setInterval(()=>{if(!room||!localStream)return;let ms=speechPending;speechPending=0;if(ms)req('voice-metrics',{ms},false).catch(()=>{})},10000);}catch{stopSpeechMeter()}}
function stopSpeechMeter(){clearInterval(meterTimer);clearInterval(meterReport);meterContext?.close().catch(()=>{});meterContext=null;speechPending=0}
let botPreference=true,socialTimer=null,socialBusy=false,socialData=null,musicUrl='',lastInviteCount=0;
const reactions=[['😜','Gıcık'],['😂','Gül'],['🤣','Kahkaha'],['😏','İşte bu'],['😎','Havalı'],['🤦','Eyvah'],['😴','Uyudun mu?'],['🤔','Düşün'],['👌','Tamam'],['🤫','Sessiz'],['🍵','Çay ısmarla'],['☕','Kahve ısmarla'],['🧿','Nazar'],['🍀','Şans'],['❤️','Kalp'],['😅','Az kalsın'],['🤩','Harika']];
const cheers=[['👏','Bravo'],['🎉','Tebrikler'],['🏆','Helal olsun'],['🙌','Harika'],['👍','Süper'],['🥳','Kutlama']];
const elapsed=(ms)=>{let s=Math.max(0,Math.floor(ms/1000));return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(x=>String(x).padStart(2,'0')).join(':')};
function formatGP(n){return Number.isFinite(n)?Number(n).toLocaleString('tr-TR'):'—'}
function choiceTabs(id,label,values,current,suffix=''){
 return '<div class="stack choice-field"><span>'+label+'</span><input type="hidden" id="'+id+'" value="'+current+'"><div role="group" aria-label="'+label+'" class="choice-tabs">'+values.map(n=>'<button type="button" data-choice="'+id+'" data-value="'+n+'" class="secondary '+(n===current?'choice-selected':'')+'" aria-pressed="'+(n===current)+'">'+n+suffix+'</button>').join('')+'</div></div>';
}
function bindChoiceTabs(){document.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>{const id=b.dataset.choice;$(id).value=b.dataset.value;document.querySelectorAll('[data-choice="'+id+'"]').forEach(x=>{const picked=x===b;x.classList.toggle('choice-selected',picked);x.setAttribute('aria-pressed',String(picked))})})}
function pointsSettings(){
 const p=room.pointsProposal,classic=room.type==='classic',batak=room.type==='batak',okey=room.type==='okey',ho=room.type==='hoskin',seated=room.seat!==null,locked=(batak||okey||ho)&&room.game?.phase==='done'&&!room.game.matchRanking;
 const count=room.seats.filter(x=>x?.online&&!x.bot).length,approved=room.seats.filter(x=>x?.online&&!x.bot&&p?.approved.includes(x.id)).length;
 return '<div class="points-settings"><div><strong>Oyun GP: '+formatGP(p?.stake??room.gpStake??200)+'</strong>'+(classic?' · Başlangıç: '+(p?.initial??room.okeyStart??32):batak?' · '+(p?.hands??room.batakHands??9)+' el':okey?' · '+(p?.hands??room.okeyHands??9)+' oyun':ho?' · Final '+(p?.target??room.rules.target??4550):'')+'</div>'+
 (locked?'<small>Maç bitince ayarlanabilir.</small>':seated?'<button class="secondary" id="pointsSettingsOpen">Puan ayarla</button>':'')+
 (p?'<small class="points-votes">Onay: '+approved+'/'+count+'</small>'+(seated&&!p.approved.includes(room.me)?'<div class="row"><button class="primary" id="pointsYes">Onayla</button><button class="secondary" id="pointsNo">Reddet</button></div>':''):'')+'</div>';
}
function pointsDialog(){
 const p=room.pointsProposal;
 dialog('<h2>Oyun puanları</h2><form class="stack" id="pointsForm"><label for="gpStakeInput">Her kaybedenin GP düşüşü</label><input id="gpStakeInput" type="number" inputmode="numeric" min="0" max="10000" step="1" required value="'+(p?.stake??room.gpStake??200)+'">'+(room.type==='classic'?'<label for="okeyStartInput">Okey başlangıç puanı</label><input id="okeyStartInput" type="number" inputmode="numeric" min="1" max="999" step="1" required value="'+(p?.initial??room.okeyStart??32)+'">':'')+(['batak','okey'].includes(room.type)?choiceTabs('matchHandsInput','Maç kaç '+(room.type==='okey'?'oyun':'el')+' sürecek?',[9,11],p?.hands??(room.type==='okey'?room.okeyHands:room.batakHands)??9,room.type==='okey'?' oyun':' el'):room.type==='hoskin'?choiceTabs('matchTargetInput','Final puanı',[3550,4550,5550],p?.target??room.rules.target??4550):'')+'<small class="muted">Tüm gerçek oyuncular onaylayınca yeni oyun başlar. GP yalnız sanal puandır; para değeri yoktur.</small><button class="primary">Onaya gönder</button><button type="button" class="secondary" id="pointsCancel">Vazgeç</button></form>');
 bindChoiceTabs();bind('pointsCancel',closeDialog);$('pointsForm').onsubmit=async e=>{e.preventDefault();if(await doAction('points-propose',{stake:Number($('gpStakeInput').value),initial:Number($('okeyStartInput')?.value??32),hands:Number($('matchHandsInput')?.value??9),target:Number($('matchTargetInput')?.value??room.rules.target??4550)}))closeDialog()};
}
function batakRanking(g){
 if(!g?.matchRanking)return '';
 return '<section class="batak-final-ranking"><h3>BATAK · '+(g.matchHands??room.batakHands??9)+' EL SONU'+'</h3>'+g.matchRanking.map(x=>'<div><b>'+x.rank+'. '+esc(room.seats[x.seat]?.name||'Oyuncu')+(x.partner!==undefined?' & '+esc(room.seats[x.partner]?.name||'Oyuncu'):'')+'</b><strong>'+x.score+' puan</strong></div>').join('')+'</section>';
}
function turnSettings(own){
 const table=['classic','okey','batak','hoskin'].includes(room.type),p=room.turnProposal;
 const current=p?.seconds??(room.rules?.timed?room.rules.seconds:table?15:0);
 const options=table?Array.from({length:51},(_,i)=>i+10):[0,10,20,30,60,120];
 return '<div class="notice stack turn-settings"><strong>'+(table?(['classic','okey'].includes(room.type)?'Taş atma süresi':'Kâğıt atma süresi'):'Hamle süresi')+': '+(current?current+' saniye':'Sınırsız')+'</strong>'+(own?'<div class="row"><select aria-label="Hamle süresi" id="turnSeconds">'+options.map(n=>'<option value="'+n+'" '+(n===current?'selected':'')+'>'+(n?n+' sn':'Sınırsız')+'</option>').join('')+'</select><button class="secondary" id="turnPropose">'+(table?'Kaydet':'Öner')+'</button></div>':'')+(p&&room.seat!==null&&!p.approved.includes(room.me)?'<div class="row"><button id="turnYes" class="primary">Onayla</button><button id="turnNo" class="secondary">Reddet</button></div>':'')+'</div>';
}
function updateSeatCountdowns(){
 const g=room?.game;const active=g&&g.phase!=='done'&&!['prebid','bid','bid-confirm','start-confirm','bury-take','bury-select'].includes(g.phase)&&!(['classic','okey'].includes(g.type)&&g.step==='draw')&&g.turnLimit&&g.turnStartedAt;
 const left=active?Math.min(g.turnLimit,Math.max(0,g.turnLimit-(Date.now()-g.turnStartedAt)/1000)):0;
 document.querySelectorAll('[data-scene-seat] .seat-name').forEach(el=>{
  const holder=el.closest('[data-scene-seat]'),seat=+holder.dataset.sceneSeat;
  if(holder.classList.contains('ho-simple-profile')){const flash=hoFlashState(g,seat);holder.classList.toggle('ho-flash-turn',flash==='ho-flash-turn');holder.classList.toggle('ho-flash-collect',flash==='ho-flash-collect');return;}
  const on=!!active&&seat===g.turn;
  el.classList.toggle('seat-countdown',on);el.classList.toggle('seat-countdown-urgent',on&&left<=3);
  if(on){el.style.setProperty('--remaining',left/g.turnLimit*100+'%');el.dataset.remaining=String(Math.ceil(left));el.setAttribute('title',(room.seats[seat]?.name||'Oyuncu')+' · '+Math.ceil(left)+' saniye');}
  else{el.style.removeProperty('--remaining');delete el.dataset.remaining;el.title=room.seats[seat]?.name||'Boş';}
 });
}
function updateClocks(){if(!room)return;updateSeatCountdowns();const lead=$('hoLeadSuit');if(lead)lead.textContent=hoLeadText(room.game);const fan=$('batakFan');if(dlg.open&&fan&&room.game?.phase==='play'&&room.game.turn===room.seat&&Date.now()>=(room.game.trickRevealUntil||0)&&!fan.querySelector('[data-card]'))openBatakSuit(+fan.dataset.fanSuit);const cue=countdownCue(room,Date.now());const clock=$('turnClock');if(clock)clock.classList.toggle('clock-urgent',!!cue);if(cue&&cue.key!==lastTickKey){lastTickKey=cue.key;if(connected&&tab==='table')playEffect(cue.seconds<=3?'urgent':'tick').catch(()=>{})}let g=room.game;document.querySelectorAll('[data-seat-clock]').forEach(el=>{if(!g)return;const i=+el.dataset.seatClock,active=g.turn===i&&g.phase!=='done';const round=g.startedAt?elapsed((g.endedAt||Date.now())-g.startedAt):'—';const accumulated=(g.turnMs?.[i]||0)+(active?Math.max(0,Date.now()-(g.lastActionAt||g.turnStartedAt||Date.now())):0);const hamle=active&&g.turnLimit?Math.max(0,Math.ceil(g.turnLimit-(Date.now()-g.turnStartedAt)/1000))+' sn':elapsed(accumulated);el.textContent='El '+round+' · Hamle '+hamle});if($('roundClock'))$('roundClock').textContent=g?.startedAt?elapsed((g.endedAt||Date.now())-g.startedAt):'—';if($('turnClock'))$('turnClock').textContent=g?.turnStartedAt&&g.phase!=='done'?(g.turnLimit?'Kalan '+Math.max(0,Math.ceil(g.turnLimit-(Date.now()-g.turnStartedAt)/1000))+' sn':elapsed(Date.now()-g.turnStartedAt)):'—';if($('roomClock'))$('roomClock').textContent=room.joined?elapsed(Date.now()-room.joined):'—'}
setInterval(updateClocks,250);
function reactionChip(r){
 const label=r.emoji==='🍵'?'Çay ısmarladı':r.emoji==='☕'?'Kahve ısmarladı':r.kind==='patakla'?'Patakla!':r.kind==='nudge'?'Bam bam! Hadi!':r.kind==='congrats'?(cheers.find(x=>x[0]===r.emoji)?.[1]||'Tebrikler'):'';
 return '<span class="reaction-chip '+(r.kind==='patakla'?'patakla-chip':r.kind==='nudge'?'bam-chip':r.kind==='congrats'?'congrats-chip':'')+(r.target===room.me?' for-me':'')+'">'+esc(r.name)+(r.targetName?' → '+esc(r.targetName):'')+' '+esc(r.emoji)+(label?' '+label:'')+'</span>';
}
function bindSeatReactions(){document.querySelectorAll('[data-seat-reaction]').forEach(el=>{const show=()=>{if(tab==='table'&&room.type!=='chat'){tableMenuOpen=false;tableTarget=el.dataset.seatReaction;tablePanel='emoji';render()}else reactionDialog(el.dataset.seatReaction)};el.onclick=show;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();show()}}})}
function reactionDialog(target=null){
 const g=room.game,players=room.seats.filter(p=>p&&p.online&&!p.bot&&p.id!==room.me),lastOpen=[...(g?.soundEvents||[])].reverse().find(e=>e.kind==='open'),preferred=room.seats[g?.phase==='done'&&Number.isInteger(g.winner)?g.winner:lastOpen?.seat]?.id;
 const jokePlayers=room.seat!==null&&g?room.seats.filter(p=>p&&p.online&&p.id!==room.me):[];
 const current=g&&g.phase!=='done'?room.seats[g.turn]:null,canNudge=room.seat!==null&&current&&!current.bot&&current.online&&current.id!==room.me&&Date.now()-(g.turnStartedAt||Date.now())>=6000;
 dialog('<h2>Masaya tepki gönder</h2><div class="stack"><h3>Şakalaş</h3><div class="emoji-grid named-emojis">'+reactions.map(([emoji,label])=>'<button data-emoji="'+esc(emoji)+'" class="secondary"><span>'+esc(emoji)+'</span><small>'+esc(label)+'</small></button>').join('')+'</div>'+
 (current&&room.seat!==null&&current.id!==room.me&&!current.bot?'<button id="bamBam" class="secondary bam-button" '+(!canNudge?'disabled':'')+'>🥊 Bam bam · '+esc(current.name)+'<small> '+(canNudge?'Hadi, sıra sende!':'Biraz sabret…')+'</small></button>':'')+
 (jokePlayers.length?'<section class="joke-action"><h3>Patakla</h3><div class="row"><select aria-label="Şaka yapılacak oyuncu" id="pataklaTarget">'+jokePlayers.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===target?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select><button class="secondary" id="pataklaSend">✋ Patakla</button></div><small class="muted">Yalnız çizgi film şakası; oyunu ve puanı etkilemez.</small></section>':'')+
 (players.length?'<h3>Tebrik et</h3><label for="cheerTarget">Oyuncu</label><select id="cheerTarget">'+players.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===(target||preferred)?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select><div class="emoji-grid named-emojis">'+cheers.map(([emoji,label])=>'<button data-cheer="'+esc(emoji)+'" class="secondary"><span>'+esc(emoji)+'</span><small>'+esc(label)+'</small></button>').join('')+'</div>':'')+
 '<button id="emojiClose" class="subtle wide">Kapat</button></div>');
 bind('emojiClose',closeDialog);
 dc.querySelectorAll('[data-emoji]').forEach(b=>b.onclick=async()=>{if(await doAction('react',{emoji:b.dataset.emoji}))closeDialog()});
 dc.querySelectorAll('[data-cheer]').forEach(b=>b.onclick=async()=>{if(await doAction('react',{kind:'congrats',emoji:b.dataset.cheer,target:$('cheerTarget').value}))closeDialog()});
 bind('pataklaSend',async()=>{if(await doAction('react',{kind:'patakla',emoji:'✋',target:$('pataklaTarget').value}))closeDialog()});
 bind('bamBam',async()=>{if(await doAction('react',{kind:'nudge',emoji:'🥊'}))closeDialog()});
}

async function refreshSocial(){if(!access||socialBusy)return;socialBusy=true;const epoch=roomEpoch;try{const data=await req('social-list',{},false);if(epoch!==roomEpoch||!access)return;socialData=data;showTableInvite(data);updateAnnouncementPreview();const count=data.invites.filter(i=>i.recipient===data.me&&i.status==='pending').length;const unread=countUnreadAnnouncements(data);$('clubMenu').textContent=count+unread?'Menü · '+(count+unread):'Menü';if(count>lastInviteCount){toast('Yeni davetin var. Menü → Arkadaşlar ve davetler.');if(!data.dnd&&navigator.vibrate)navigator.vibrate(120)}lastInviteCount=count;}catch(e){if(e.status===403&&access&&epoch===roomEpoch)await lockAccess(e.message)}finally{socialBusy=false}}
const REPORT_REASONS={unknown:'Tanımıyorum / üyeliği kontrol edilsin',harassment:'Rahatsız edici davranış',abuse:'Hakaret / kötüye kullanım',other:'Diğer'};
function reportDialog(label,target){
 dialog('<h2>Üyeyi şikâyet et</h2><form id="reportForm" class="stack"><p><strong>'+esc(label)+'</strong></p><p class="muted">Bildirim yalnız yetkili yöneticilere gider. Kişi otomatik çıkarılmaz; yönetici önce inceleme yapar.</p><label for="reportReason">Neden</label><select id="reportReason">'+Object.entries(REPORT_REASONS).map(([k,v])=>'<option value="'+k+'">'+esc(v)+'</option>').join('')+'</select><label for="reportDetails">Açıklama (isteğe bağlı)</label><textarea id="reportDetails" maxlength="350" rows="3" placeholder="Ne oldu?"></textarea><button class="danger">Şikâyeti gönder</button><button type="button" class="subtle" id="cancelReport">Vazgeç</button><div id="reportError" class="error"></div></form>');
 bind('cancelReport',closeDialog);$('reportForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await req('social-report',{...target,reason:$('reportReason').value,details:$('reportDetails').value},false);closeDialog();toast('Bildirim yönetime gönderildi.')}catch(e){$('reportError').textContent=e.message;b.disabled=false}};
}
async function adminReports(){
 try{const out=await req('admin-reports',{},false);dialog('<h2>Üye şikâyetleri</h2><div class="stack"><p class="muted">Şikâyet bir iddiadır. Üyeliği kaldırmadan önce kişiyi doğrula.</p><div class="grant-list">'+(out.reports.length?out.reports.map(r=>'<div class="grant-row"><strong>'+esc(r.target_label)+'</strong><small>'+esc(REPORT_REASONS[r.reason]||r.reason)+' · '+(r.status==='pending'?'İnceleme bekliyor':'Kapalı')+'</small><p class="muted">Bildiren: '+esc(r.reporter_label)+' · '+new Date(r.created).toLocaleString('tr-TR')+'</p>'+(r.details?'<p>'+esc(r.details)+'</p>':'')+(r.status==='pending'?'<div class="row wrap"><button class="secondary" data-resolve-report="'+r.id+'">İncelemeyi kapat</button>'+(r.target.startsWith('guest:')?'<button class="danger" data-remove-reported="'+esc(r.target.slice(6))+'" data-resolve-id="'+r.id+'">Üyelikten çıkar</button>':'')+'</div>':'')+'</div>').join(''):'<p class="muted">Şikâyet yok.</p>')+'</div><button class="subtle" id="backReports">Yönetime dön</button></div>');
 bind('backReports',adminPanel);
 dc.querySelectorAll('[data-resolve-report]').forEach(b=>b.onclick=async()=>{try{await req('admin-report-resolve',{id:b.dataset.resolveReport},false);adminReports()}catch(e){error(e)}});
 dc.querySelectorAll('[data-remove-reported]').forEach(b=>b.onclick=async()=>{if(!confirm('Üyeyi inceledin mi? Oyun ve sohbet erişimi kapatılsın mı?'))return;try{await req('admin-revoke',{id:b.dataset.removeReported},false);await req('admin-report-resolve',{id:b.dataset.resolveId},false);toast('Üyelik kaldırıldı.');adminReports()}catch(e){error(e)}});
 }catch(e){error(e)}
}
function countUnreadAnnouncements(data){let seen=Number(localStorage.getItem('kahve.announcements.'+data.me)||0);return (data.announcements||[]).filter(a=>a.created>seen).length}
function updateAnnouncementPreview(){if(!$('announcementPreview')||!socialData)return;const list=socialData.announcements||[],n=countUnreadAnnouncements(socialData);$('announcementPreview').textContent=list.length?(n?n+' yeni · ':'')+list[0].title:'Henüz duyuru yok.'}
function announcementRows(announcements,manage=false){return announcements.length?announcements.map(a=>'<article class="grant-row announcement"><strong>'+(a.pinned?'📌 ':'')+esc(a.title)+'</strong><small class="muted">'+new Date(a.created).toLocaleString('tr-TR')+'</small><p>'+esc(a.body)+'</p>'+(manage?'<button class="danger" data-delete-announcement="'+a.id+'">Duyuruyu kaldır</button>':'')+'</article>').join(''):'<p class="muted">Henüz duyuru yok.</p>'}
async function announcementsDialog(){try{const out=await req('social-announcements',{},false);if(socialData){localStorage.setItem('kahve.announcements.'+socialData.me,String(Math.max(0,...out.announcements.map(a=>a.created))));updateAnnouncementPreview();}dialog('<h2>Duyurular</h2><div class="stack"><div class="announcement-list">'+announcementRows(out.announcements)+'</div><button id="closeAnnouncements" class="subtle">Kapat</button></div>');bind('closeAnnouncements',closeDialog);refreshSocial()}catch(e){error(e)}}
async function adminAnnouncements(){try{const out=await req('admin-announcements',{},false);dialog('<h2>Duyuruları yönet</h2><form id="announcementForm" class="stack"><label for="announcementTitle">Başlık</label><input id="announcementTitle" maxlength="80" required><label for="announcementBody">Duyuru metni</label><textarea id="announcementBody" rows="4" maxlength="1000" required></textarea><label class="check-line"><input type="checkbox" id="pinAnnouncement"> Üstte sabitle</label><button class="primary">Duyuruyu yayınla</button><div class="error" id="announcementError"></div></form><div class="announcement-list">'+announcementRows(out.announcements,true)+'</div><button class="subtle wide" id="backAnnouncements">Yönetime dön</button>');
 bind('backAnnouncements',adminPanel);$('announcementForm').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await req('admin-announcement-create',{title:$('announcementTitle').value,body:$('announcementBody').value,pinned:$('pinAnnouncement').checked},false);toast('Duyuru yayınlandı.');refreshSocial();adminAnnouncements()}catch(e){$('announcementError').textContent=e.message;b.disabled=false}};
 dc.querySelectorAll('[data-delete-announcement]').forEach(b=>b.onclick=async()=>{if(!confirm('Duyuru kaldırılsın mı?'))return;try{await req('admin-announcement-delete',{id:b.dataset.deleteAnnouncement},false);refreshSocial();adminAnnouncements()}catch(e){error(e)}});
 }catch(e){error(e)}}
function avatarMarkup(m){return m?.avatar&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(m.avatar)?'<img class="player-avatar" src="'+esc(m.avatar)+'" alt="">':'<span class="player-avatar avatar-fallback" aria-hidden="true">'+(m?.bot?'♟':esc((m?.name||'?').slice(0,1).toLocaleUpperCase('tr-TR')))+'</span>'}
async function profileDialog(){
 try{const out=await req('profile-get',{},false);
 dialog('<h2>Profil fotoğrafım</h2><div class="stack"><div class="profile-preview">'+avatarMarkup({avatar:out.avatar,name:access?.label||'Oyuncu'})+'</div><p class="muted">Fotoğrafın Katılımcılar bölümünde görünür; oyun masasında yalnızca isimler gösterilir. İstediğin zaman değiştirebilir veya kaldırabilirsin.</p><input type="file" id="profileFile" accept="image/*"><button id="removeProfilePhoto" class="secondary">Fotoğrafı kaldır</button><button id="closeProfile" class="subtle">Kapat</button></div>');
 bind('closeProfile',closeDialog);
 bind('removeProfilePhoto',async()=>{try{await req('profile-save',{avatar:''},false);toast('Profil fotoğrafı kaldırıldı.');profileDialog();if(room)poll()}catch(e){error(e)}});
 $('profileFile').onchange=async e=>{const f=e.target.files?.[0];if(!f)return;let img;try{if(f.size>15*1024*1024)throw new Error('Fotoğraf 15 MB altında olmalı.');img=await createImageBitmap(f);const c=document.createElement('canvas');c.width=c.height=112;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,112,112);const side=Math.min(img.width,img.height);ctx.drawImage(img,(img.width-side)/2,(img.height-side)/2,side,side,0,0,112,112);let q=.8,photo=c.toDataURL('image/jpeg',q);while(photo.length>20000&&q>.2){q-=.12;photo=c.toDataURL('image/jpeg',q)}await req('profile-save',{avatar:photo},false);toast('Profil fotoğrafı kaydedildi.');profileDialog();if(room)poll()}catch(e){error(e)}finally{img?.close()}};
 }catch(e){error(e)}
}
async function statsDialog(){try{const data=await req('profile-stats',{},false);const renderStats=(all=false)=>{const rows=data.leaderboard.slice(0,all?data.leaderboard.length:3);dialog('<h2>Profilim</h2><strong class="gp-pill">GP: '+formatGP(data.own.gp)+'</strong><div class="profile-stats"><div><small>Toplam puan</small><strong>'+data.own.points+'</strong></div><div><small>Oynanan oyun</small><strong>'+data.own.games+'</strong></div><div><small>Kazanılan</small><strong>'+data.own.wins+'</strong></div><div><small>Kaybedilen</small><strong>'+data.own.losses+'</strong></div></div><h3>Oyun istatistikleri</h3><table class="stats"><thead><tr><th>Oyun</th><th>Oynanan</th><th>Puan</th></tr></thead><tbody>'+data.games.map(x=>'<tr><td>'+esc(gameTitle(x.game))+'</td><td>'+x.games+'</td><td>'+x.points+'</td></tr>').join('')+'</tbody></table><h3>🏆 GENEL SIRALAMA</h3><div class="leaderboard '+(all?'leaderboard-all':'')+'">'+(rows.length?rows.map(x=>'<div class="leader-row"><span>'+(['🥇','🥈','🥉'][x.rank-1]||x.rank+'.')+'</span><div class="grow"><b>'+esc(x.label)+(x.self?' (Sen)':'')+'</b><small>'+x.games+' oyun</small></div><strong>'+x.points+' P</strong></div>').join(''):'<p class="muted">Henüz tamamlanan oyun yok.</p>')+'</div>'+(data.leaderboard.length>3?'<button class="secondary wide" id="moreRanks">'+(all?'DAHA AZ':'DAHA FAZLA')+'</button>':'')+'<button id="editProfilePhoto" class="secondary wide">Profil fotoğrafım</button><button id="closeStats" class="subtle wide">Kapat</button>');bind('moreRanks',()=>renderStats(!all));bind('editProfilePhoto',profileDialog);bind('closeStats',closeDialog)};renderStats()}catch(e){error(e)}}
function clubMenu(){dialog('<h2>KAHVE ZAMANI</h2><div class="stack"><button id="profileMenu" class="secondary">Profilim ve sıralama</button><button id="friendsMenu" class="primary">Arkadaşlar ve davetler'+(lastInviteCount?' ('+lastInviteCount+')':'')+'</button><button id="announcementsMenu" class="secondary">Duyurular</button><button id="clubMusicLibrary" class="secondary">♫ Müzik kutusu</button><button id="clubPersonalEffects" class="secondary">Özel buton ve oyun sesleri</button><button id="audioSettingsMenu" class="secondary">Ses ayarları</button><button id="leaveMenu" class="secondary" '+(!room?'hidden':'')+'>Odadan / masadan ayrıl</button><button id="logoutMenu" class="danger">Hesaptan çıkış yap</button><button id="menuClose" class="subtle">Kapat</button></div>');bind('menuClose',closeDialog);bind('profileMenu',statsDialog);bind('friendsMenu',friendsDialog);bind('announcementsMenu',announcementsDialog);bind('clubMusicLibrary',musicBoxDialog);bind('clubPersonalEffects',personalEffectsDialog);bind('audioSettingsMenu',audioSettings);bind('leaveMenu',()=>{closeDialog();returnToSalon()});bind('logoutMenu',async()=>{if(!confirm('Hesaptan çıkış yapılsın mı?'))return;releaseMusic();if(access?.kind==='owner'){try{if(room)await req('leave',{},false);await req('social-offline',{},false)}catch{}stopVoice();location.href='/signout-with-chatgpt?return_to=%2F';}else await logoutMember()})}
const inviteName=i=>({poke:'Dürttü',talk:'Konuşalım mı?',game:'Oyuna var mısın?',table:'Masama davet'}[i.kind]||'Davet');
async function friendsDialog(){try{socialData=await req('social-list',{},false)}catch(e){error(e);return}let data=socialData;dialog('<h2>Arkadaşlar ve davetler</h2><div class="stack"><label class="check-line"><input id="dndToggle" type="checkbox" '+(data.dnd?'checked':'')+'> Rahatsız edilmeme</label><label for="friendSearch">İsimle ara</label><input id="friendSearch" placeholder="Arkadaşının adı"><label for="inviteGame">Oyun daveti için</label><select id="inviteGame"><option value="tavla">Tavla</option><option value="batak">Batak</option><option value="okey">101 Okey</option><option value="classic">OKEY</option><option value="hoskin">Hoşkin</option></select><div id="friendList" class="social-list"></div><h3>Davetler</h3><div id="inviteList" class="social-list"></div><button id="friendsRefresh" class="secondary">Yenile</button><button id="friendsClose" class="subtle">Kapat</button></div>');
 const draw=()=>{const q=$('friendSearch').value.toLocaleLowerCase('tr');$('friendList').innerHTML=data.users.filter(u=>u.label.toLocaleLowerCase('tr').includes(q)).map(u=>'<div class="grant-row"><strong>'+esc(u.label)+'</strong><small class="muted">'+(u.online?'● Çevrim içi':'○ Çevrim dışı')+(u.location?' · '+esc(u.location):'')+(u.dnd?' · Rahatsız etmeyin':'')+'</small><div class="row wrap">'+[['poke','Dürt'],['game','Oyuna var mısın?'],['talk','Konuşalım mı?'],...(room&&room.type!=='chat'?[['table','Masama davet et']]:[])].map(([k,label])=>'<button data-to="'+esc(u.id)+'" data-kind="'+k+'" class="subtle" '+(u.dnd?'disabled':'')+'>'+label+'</button>').join('')+'<button class="subtle report-button" data-report-id="'+esc(u.id)+'">Şikâyet</button></div></div>').join('')||'<p class="muted">Üye bulunamadı.</p>';
 dc.querySelectorAll('[data-report-id]').forEach(b=>b.onclick=()=>{const u=data.users.find(x=>x.id===b.dataset.reportId);if(u)reportDialog(u.label,{to:u.id})});
 dc.querySelectorAll('[data-to]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await req('social-send',{to:b.dataset.to,kind:b.dataset.kind,game:$('inviteGame').value},false);toast('Davet gönderildi.')}catch(e){error(e)}finally{b.disabled=false}});
 const status={pending:'Yanıt bekleniyor',accepted:'Varım',declined:'Müsait değilim',later:'Sonra'};
 $('inviteList').innerHTML=data.invites.map(i=>{let incoming=i.recipient===data.me,other=incoming?i.label:data.users.find(u=>u.id===i.recipient)?.label||'Üye';let html='<div class="grant-row"><strong>'+esc(other)+' · '+inviteName(i)+'</strong><small class="muted">'+(i.game&&i.kind==='game'?gameTitle(i.game)+' · ':'')+(incoming?'Gelen':'Gönderilen')+' · '+status[i.status]+'</small>';if(incoming&&i.status==='pending')html+='<div class="row wrap">'+[['accepted',i.kind==='table'?'Kabul et':'Varım'],['later','Sonra'],['declined','Müsait değilim']].map(([v,t])=>'<button class="secondary" data-answer="'+v+'" data-invite="'+i.id+'">'+t+'</button>').join('')+'</div>';if(i.status==='accepted'&&i.room_id)html+='<button class="primary" data-enter="'+esc(i.room_id)+'">Odaya katıl</button>';if(i.status==='accepted'&&i.kind==='game'&&!i.room_id&&!incoming)html+='<button class="secondary" data-newgame="'+esc(i.game||'batak')+'">Masa aç</button>';return html+'</div>'}).join('')||'<p class="muted">Henüz davet yok.</p>';
 dc.querySelectorAll('[data-answer]').forEach(b=>b.onclick=async()=>{try{const i=data.invites.find(x=>x.id===b.dataset.invite);if(i&&await answerInvitation(i,b.dataset.answer)&&(b.dataset.answer!=='accepted'||!['table','talk'].includes(i.kind)))await friendsDialog()}catch(e){error(e)}});
 dc.querySelectorAll('[data-enter]').forEach(b=>b.onclick=()=>switchRoom(b.dataset.enter));dc.querySelectorAll('[data-newgame]').forEach(b=>b.onclick=async()=>{if(await exitForSwitch())createDialog(b.dataset.newgame)});
 };
 draw();$('friendSearch').oninput=draw;$('dndToggle').onchange=async()=>{try{await req('social-dnd',{enabled:$('dndToggle').checked},false)}catch(e){error(e)}};bind('friendsRefresh',friendsDialog);bind('friendsClose',closeDialog);
}
async function exitForSwitch(){if(!room){closeDialog();return true}if(!confirm('Mevcut odadan ayrılmak istiyor musun?'))return false;if(!await doAction('leave'))return false;await resetRoom();return true}
async function switchRoom(id){if(room?.id===id){closeDialog();return}if(!await exitForSwitch())return;joinPrompt(id,true,id.startsWith('ffffca')?'spectator':'player')}
const TURKU_ARTISTS=['Kardeş Türküler','Kıvırcık Ali','Âşık Mahzuni Şerif','Ahmet Kaya','Grup Yorum','Engin Nurşani'];
const TURKU_ARCHIVES=[
 {title:'TRT Dinle · Türk Halk Müziği',url:'https://www.trtdinle.com/genre/turk-halk-muzigi',note:'Resmî türkü arşivi'},
 {title:'TRT Türkü · Canlı',url:'https://radyo.trt.net.tr/turku',note:'Canlı radyo'},
 {title:'Önceki YouTube bağlantısı',url:PREVIOUS_MUSIC_URL,note:'Kaydedilmiş müzik kaynağın'},
 {title:'Türkü repertuvarı',url:'https://www.turkudostlari.net/liste.asp?x=5',note:'Binlerce eser başlığı'}
];
const turkuKey=s=>String(s||'').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').trim();
const turkuArtistUrl=name=>'https://www.youtube.com/results?search_query='+encodeURIComponent(name+' türkü');
let tbSerial=0,tbTimer=null,tbQueue=[],tbRepeatQueue=[],tbCategory='all';
const tbCategories=[['all','Tümü'],['song','Şarkılar'],['folk','Türküler'],['mixed','Karışık']];
function tableMusicMode(){return !!room&&musicListenMode==='table'}
function musicMuteLabel(){return tableMusicMode()?(tableMusicMuted||nativeSharedPaused||gameBgVolume===0?'🔊 Sesi aç':'🔇 Sessiz'):(gameBgVolume===0?'🔊 Sesi aç':'🔇 Sessiz')}
function toggleMusicMute(){
 if(tableMusicMode()){if(nativeSharedPaused){resumeNativeAudio();return}if(gameBgVolume===0){tableMusicMuted=false;setMusicVolume(Math.round((lastMusicVolume||.16)*100))}else tableMusicMuted=!tableMusicMuted;syncTableMusic();syncMusicVolumeControls();updateTableMusicUI();return}
 if(gameBgVolume>0){lastMusicVolume=gameBgVolume;setMusicVolume(0)}else setMusicVolume(Math.round((lastMusicVolume||.16)*100));
}
function musicModeMarkup(){
 if(!room)return '';
 const shared=room.tableMusic,table=tableMusicMode(),controls=room.seat!==null||room.type==='chat';
 return '<div class="music-listen-modes"><div class="choice-tabs"><button type="button" data-listen-mode="table" class="secondary '+(table?'choice-selected':'')+'" aria-pressed="'+table+'">Masa müziği</button><button type="button" data-listen-mode="self" class="secondary '+(!table?'choice-selected':'')+'" aria-pressed="'+(!table)+'">Self müziğim</button></div><div id="tableMusicSummary" class="muted">'+(shared?'Masada: '+esc(shared.title)+' · '+esc(shared.by):'Masada müzik seçilmedi.')+'</div><div class="row wrap"><button type="button" class="secondary" data-table-listen>'+tableListenLabel()+'</button>'+(controls&&shared?'<button type="button" class="subtle" data-table-stop>Masada durdur</button>':'')+'</div><small class="muted">'+(table?'Seçtiğin parça masadaki dinleyenlere ortak çalar.':'Seçtiğin parça sadece sana çalar.')+'</small></div>';
}
function tableListenLabel(){return !tableMusicMode()?'Masa müziğini dinle':tableMusicMuted?'🔊 Masa sesini aç':nativeSharedPaused?'▶ Masa müziğini dinle':sharedBlocked?'▶ Masa müziğini dinle':'🔇 Masayı sessize al'}
function updateTableMusicUI(){
 const shared=room?.tableMusic;
 const summary=$('tableMusicSummary');if(summary)summary.textContent=shared?'Masada: '+shared.title+' · '+shared.by:'Masada müzik seçilmedi.';
 document.querySelectorAll('[data-table-listen]').forEach(b=>b.textContent=tableListenLabel());
 const status=$('tableMusicMenuStatus');if(status)status.textContent=shared?'Masada: '+shared.title:'Masa müziği seçilmedi';
 if(tableMusicMode()&&$('tbNowTitle')){$('tbNowTitle').textContent=shared?.title||'Masa müziği';$('tbNowStatus').textContent=tableMusicMuted?'Sessiz':nativeSharedPaused?'Duraklatıldı':sharedBlocked?'Dinlemek için dokun':shared?musicMessage:'Parça seç';$('tbNowPlay').textContent=tableListenLabel()}
 if(typeof syncGameMusicBubble==='function')syncGameMusicBubble();
}
function stopSharedPlayback(){
 if(sharedPlayback){sharedPlayback=false;sharedMusicKey='';sharedBlocked=false;nativeSharedPaused=false;releaseMusic();gameBgMode='off';musicMessage='Kapalı'}
}
function chooseMusicMode(mode,open=true){
 if(!room)mode='self';
 if(mode==='self'){const wasShared=sharedPlayback;stopSharedPlayback();musicListenMode='self';if(wasShared){musicName='Kişisel müzik';selectedMusicLink=DEFAULT_MUSIC_URL}}
 else if(musicListenMode!=='table'){releaseMusic();musicListenMode='table';tableMusicMuted=false;sharedMusicKey='';}
 syncTableMusic();if(open)turkuBoxDialog();else updateTableMusicUI();
}
function elapsedTableTrack(track,duration){
 const elapsed=Math.max(0,(Date.now()-tableClockOffset-track.startedAt)/1000);
 return Number.isFinite(duration)&&duration>0?elapsed%duration:elapsed;
}
function syncSharedAudioTime(track,audio){
 if(Number.isFinite(audio.duration)&&audio.duration>0){const target=elapsedTableTrack(track,audio.duration);if(Math.abs(audio.currentTime-target)>1.5)try{audio.currentTime=target}catch{}}
}
function markSharedBlocked(track){if(room?.tableMusic?.id!==track.id||!sharedPlayback)return;sharedBlocked=true;musicMessage='Dinlemek için Masa müziğini dinle düğmesine dokun.';updateTableMusicUI();toast(musicMessage)}
async function startSharedAudio(track){
 releaseMusic();sharedPlayback=true;sharedMusicKey=room.id+':'+track.id;sharedBlocked=false;tbQueue=[];tbRepeatQueue=[];selectedTurkuTrack=null;gameBgMode='custom';const attempt=musicAttempt,p=$('musicPlayer');musicName=track.title;musicMessage='Masa müziği yükleniyor…';turkuLoading=true;syncMusicUi();
 try{
  if(track.kind==='upload'){
   const res=await fetch('/api/turkubox-audio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:track.trackId,accessPass})});if(!res.ok)throw Error('Masa müziği alınamadı.');const blob=await res.blob();if(attempt!==musicAttempt)return;musicUrl=URL.createObjectURL(blob);p.src=musicUrl;p.loop=true;
  }else{musicUrl=track.value;p.src=musicUrl;p.loop=false}
  p.onloadedmetadata=()=>{if(attempt===musicAttempt&&track.kind==='upload')syncSharedAudioTime(track,p)};
  applyMusicVolume();turkuLoading=false;
  try{await p.play();if(attempt===musicAttempt){sharedBlocked=false;musicMessage='Masa müziği çalıyor';if(track.kind==='upload')syncSharedAudioTime(track,p)}}catch{if(attempt===musicAttempt)markSharedBlocked(track)}
 }catch(e){if(attempt===musicAttempt){musicMessage=e.message;sharedBlocked=true;toast(e.message)}}
 finally{if(attempt===musicAttempt){turkuLoading=false;syncMusicUi();updateTableMusicUI()}}
}
function syncTableMusic(force=false){
 const track=room?.tableMusic;
 if(!tableMusicMode()||tableMusicMuted||!track){stopSharedPlayback();updateTableMusicUI();return}
 if(nativeSharedPaused&&sharedPlayback){updateTableMusicUI();return}
 const key=room.id+':'+track.id;
 if(sharedMusicKey===key&&!force){if(sharedPlayback&&!sharedBlocked&&track.kind==='upload'&&!$('musicPlayer').paused)syncSharedAudioTime(track,$('musicPlayer'));if(sharedPlayback&&!sharedBlocked&&track.kind==='youtube'&&inlineYoutubePlayer){try{const duration=inlineYoutubePlayer.getDuration?.();if(duration>0&&inlineYoutubePlayer.getPlayerState?.()===1){const target=elapsedTableTrack(track,duration);if(Math.abs(inlineYoutubePlayer.getCurrentTime?.()-target)>2.5)inlineYoutubePlayer.seekTo(target,true)}}catch{}}updateTableMusicUI();return}
 if(track.kind==='youtube'){sharedPlayback=true;sharedMusicKey=key;sharedBlocked=false;playYoutubeInTable(track.value,track.title,{shared:track})}
 else startSharedAudio(track);
 updateTableMusicUI();
}
async function tableListenToggle(){
 if(!room)return;
 if(!tableMusicMode()){chooseMusicMode('table',false);return}
 if(tableMusicMuted){tableMusicMuted=false;syncTableMusic();syncMusicVolumeControls();return}
 if(nativeSharedPaused){return resumeNativeAudio()}
 if(sharedBlocked&&room.tableMusic){
  const track=room.tableMusic,p=$('musicPlayer');
  if(track.kind==='youtube'&&inlineYoutubePlayer){try{inlineYoutubePlayer.playVideo();sharedBlocked=false;updateTableMusicUI()}catch{}return}
  if(p.src&&sharedPlayback){try{await p.play();if(track.kind==='upload')syncSharedAudioTime(track,p);sharedBlocked=false;musicMessage='Masa müziği çalıyor';updateTableMusicUI()}catch{markSharedBlocked(track)}return}
  syncTableMusic(true);return
 }
 if(!room.tableMusic)return turkuBoxDialog();
 tableMusicMuted=true;syncTableMusic();syncMusicVolumeControls();updateTableMusicUI();
}
async function chooseTableTrack(data){
 if(!room)return false;
 if(room.seat===null&&room.type!=='chat'){toast('Masa müziğini yalnız oyuncular seçebilir.');return false}
 if(!tableMusicMode())chooseMusicMode('table',false);
 try{await req('table-music-play',data);closeDialog();return true}catch(e){error(e);return false}
}
function turkuBoxDialog(){
 dialog('<section class="tb music-library"><div class="tb-head"><div><h2>♫ MÜZİK KUTUSU</h2><p class="muted">Oyun oynarken veya salondayken dinle</p></div><button class="subtle" id="tbClose">Kapat ×</button></div>'+musicModeMarkup()+'<div class="tb-now"><div><strong id="tbNowTitle">'+esc(musicName)+'</strong><small id="tbNowStatus">'+esc(musicMessage||'Müzik hazır')+'</small></div><button class="secondary" id="tbNowPlay">'+(turkuLoading||musicSourceOpen()||musicUrl&&!$('musicPlayer').paused?'MÜZİK KAPAT':'▶ MÜZİK AÇ')+'</button></div>'+musicVolumeMarkup('tbVolume')+'<label for="tbSearch">Sanatçı veya parça ara</label><input id="tbSearch" type="search" placeholder="Örn. Barış Manço, Ötme Bülbül" maxlength="100" autocomplete="off"><div class="music-filters">'+tbCategories.map(([k,t])=>'<button class="'+(k===tbCategory?'primary':'secondary')+'" data-music-filter="'+k+'" aria-pressed="'+(k===tbCategory)+'">'+t+'</button>').join('')+'</div><div class="row wrap"><button class="primary grow" id="tbPlayAll" hidden>▶ Sırayla çal</button><button class="secondary grow" id="tbShuffle" hidden>⤨ Karışık çal</button></div><p class="muted" id="tbCount">'+(access?'Liste yükleniyor…':'Arşiv için üye girişi yap.')+'</p><div id="tbList" class="tb-list"></div><div class="row wrap" id="tbPaging" hidden><button class="subtle" id="tbPrev">Önceki</button><span id="tbPage"></span><button class="subtle" id="tbNext">Sonraki</button></div>'+
 (access?'<details class="tb-add" id="tbAdd"><summary>+ Müzik yükle / sürükle bırak</summary><form id="tbUploadForm" class="stack"><label for="tbCategory">Kategori</label><select id="tbCategory"><option value="song">Şarkılar</option><option value="folk">Türküler</option><option value="mixed">Karışık / diğer</option></select><label id="tbDrop" class="music-drop" for="tbFile">MP3 veya ses dosyalarını buraya bırak ya da seç</label><input id="tbFile" type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac,.webm" multiple><small id="tbChosen" class="muted">Her dosya en fazla 15 MB</small><label class="check-line"><input id="tbRights" type="checkbox" required> Kendi kaydım veya paylaşım iznim var.</label><button class="primary" type="submit">Seçilenleri arşive yükle</button><p id="tbUploadStatus" role="status" class="muted"></p></form></details><details class="tb-add"><summary>+ Bağlantı ekle</summary><form id="tbLinkForm" class="stack"><label for="tbLinkTitle">Sanatçı – parça adı</label><input id="tbLinkTitle" required maxlength="120"><label for="tbLink">Müzik bağlantısı</label><input id="tbLink" type="url" required maxlength="600"><label for="tbLinkCategory">Kategori</label><select id="tbLinkCategory"><option value="mixed">Karışık / diğer</option><option value="song">Şarkılar</option><option value="folk">Türküler</option></select><button class="primary" type="submit">Kaydet</button></form></details>':'')+
 '<div class="row wrap"><button class="secondary grow" id="tbYoutubeHome">YouTube Müzik kutusu</button><button class="subtle grow" id="tbOtherSettings">Radyo ve diğer kaynaklar</button></div><small class="muted">Arşivdeki dosyalar oyunlar arasında kesilmez. Müzik kişisel olarak çalar.</small></section>');
 bind('tbClose',closeDialog);bind('tbNowPlay',()=>tableMusicMode()?tableListenToggle():toggleMusic());updateTableMusicUI();bind('tbYoutubeHome',youtubeOptionsDialog);bind('tbOtherSettings',musicDialog);
 $('tbSearch').oninput=()=>{clearTimeout(tbTimer);if(access)tbTimer=setTimeout(()=>refreshTurkuList(0),180)};
 dc.querySelectorAll('[data-music-filter]').forEach(b=>b.onclick=()=>{tbCategory=b.dataset.musicFilter;dc.querySelectorAll('[data-music-filter]').forEach(x=>{x.className=x.dataset.musicFilter===tbCategory?'primary':'secondary';x.setAttribute('aria-pressed',String(x.dataset.musicFilter===tbCategory))});if(access)refreshTurkuList(0)});
 if(!access)return;
 $('tbLinkForm').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('button');b.disabled=true;try{const r=await req('turkubox-add',{title:$('tbLinkTitle').value,url:$('tbLink').value,category:$('tbLinkCategory').value},false);f.reset();toast(r.duplicate?'Bu bağlantı zaten listede.':'Parça kaydedildi.');await refreshTurkuList(0)}catch(e){error(e)}finally{b.disabled=false}};
 let files=[];
 const selectFiles=batch=>{files=Array.from(batch);$('tbChosen').textContent=files.length?files.length+' dosya seçildi: '+files.map(f=>f.name).join(', '):'Her dosya en fazla 15 MB'};
 $('tbFile').onchange=()=>selectFiles($('tbFile').files);
 $('tbDrop').ondragover=e=>{e.preventDefault();e.currentTarget.classList.add('drop-active')};$('tbDrop').ondragleave=e=>e.currentTarget.classList.remove('drop-active');
 $('tbDrop').ondrop=e=>{e.preventDefault();e.currentTarget.classList.remove('drop-active');selectFiles(e.dataTransfer.files)};
 $('tbUploadForm').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('button'),status=$('tbUploadStatus');
  if(!files.length){status.textContent='Ses dosyası seç.';return}
  if(!$('tbRights').checked){status.textContent='Paylaşım iznini onayla.';return}
  const batch=[...files],category=$('tbCategory').value;let ok=0,errors=[];b.disabled=true;
  for(const file of batch){status.textContent=(ok+errors.length+1)+' / '+batch.length+' yükleniyor…';try{if(!file.size||file.size>15*1024*1024)throw Error('15 MB sınırı');const data=new FormData();data.set('file',file);data.set('title',file.name.replace(/\.[^.]+$/,'').replace(/[-_]+/g,' '));data.set('category',category);data.set('rights','yes');const res=await fetch('/api/turkubox-upload',{method:'POST',headers:{'X-Kahve-Access':accessPass},body:data});const out=await res.json();if(!res.ok)throw Error(out.error||'Yüklenemedi');ok++}catch(e){errors.push(file.name+': '+e.message)}}
  f.reset();files=[];if($('tbChosen'))$('tbChosen').textContent='Her dosya en fazla 15 MB';status.textContent=ok+' parça eklendi.'+(errors.length?' Hatalar: '+errors.join('; '):'');b.disabled=false;await refreshTurkuList(0);
 };
 refreshTurkuList(0);
}
async function musicQueue(shuffle=false){
 const query=$('tbSearch')?.value||'',category=tbCategory,all=[];let page=0;
 try{for(;;){const data=await req('turkubox-list',{query,category,page},false);all.push(...data.tracks.filter(t=>t.kind==='upload'));if((page+1)*data.pageSize>=data.total)break;page++}
 if(!all.length)return toast('Çalınabilir ses dosyası yok.');
 if(shuffle||category==='mixed')for(let i=all.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[all[i],all[j]]=[all[j],all[i]]}
 tbRepeatQueue=[...all];tbQueue=all.slice(1);playTurkuTrack(all[0],true);
 }catch(e){error(e)}
}
async function refreshTurkuList(page=0){
 const root=$('tbList');if(!root||!access)return;const serial=++tbSerial,query=$('tbSearch').value;try{const data=await req('turkubox-list',{query,page,category:tbCategory},false);if(serial!==tbSerial||$('tbList')!==root)return;
 $('tbCount').textContent=data.total+' eşleşen parça · '+data.all+' toplam';root.innerHTML=data.tracks.map(t=>'<div class="tb-track"><button class="tb-play" data-tb-play="'+esc(t.id)+'" aria-label="Çal '+esc(t.title)+'">▶ Çal</button><div class="tb-track-info"><strong>'+esc(t.title)+'</strong><small>'+({song:'Şarkı',folk:'Türkü',mixed:'Karışık'}[t.category]||'Karışık')+' · '+(t.kind==='upload'?'Ses dosyası':'Bağlantı')+'</small></div>'+(t.canRemove?'<button class="subtle" data-tb-remove="'+esc(t.id)+'" aria-label="Kaldır">×</button>':'')+'</div>').join('')||'<p class="muted">Parça bulunamadı.</p>';
 $('tbPlayAll').hidden=tableMusicMode()||!data.tracks.some(t=>t.kind==='upload');$('tbShuffle').hidden=$('tbPlayAll').hidden;
 $('tbPlayAll').onclick=()=>musicQueue(false);$('tbShuffle').onclick=()=>musicQueue(true);
 root.querySelectorAll('[data-tb-play]').forEach(b=>b.onclick=()=>{tbQueue=[];tbRepeatQueue=[];playTurkuTrack(data.tracks.find(t=>t.id===b.dataset.tbPlay))});
 root.querySelectorAll('[data-tb-remove]').forEach(b=>b.onclick=async()=>{if(!confirm('Bu parçayı ortak listeden kaldır?'))return;b.disabled=true;try{await req('turkubox-remove',{id:b.dataset.tbRemove},false);await refreshTurkuList(0)}catch(e){error(e);b.disabled=false}});
 $('tbPaging').hidden=data.total<=data.pageSize;$('tbPrev').disabled=page===0;$('tbNext').disabled=(page+1)*data.pageSize>=data.total;$('tbPage').textContent=(page+1)+' / '+Math.max(1,Math.ceil(data.total/data.pageSize));$('tbPrev').onclick=()=>refreshTurkuList(page-1);$('tbNext').onclick=()=>refreshTurkuList(page+1);
 }catch(e){if($('tbList')===root&&serial===tbSerial)root.textContent=e.message}
}
async function playTurkuTrack(track,queued=false){
 if(!track)return;if(!queued&&tableMusicMode())return chooseTableTrack({trackId:track.id});if(!room)musicListenMode='self';if(!queued){tbQueue=[];tbRepeatQueue=[]}
 const p=$('musicPlayer');
 if(track.kind==='link'){selectedTurkuTrack=track;return openTurkuSource(track.url,track.title)}
 if(selectedTurkuTrack?.id===track.id&&musicUrl.startsWith('blob:')&&p.paused){try{await p.play();musicMessage='Çalıyor';closeDialog()}catch{toast('Ses dosyası oynatılamadı.')}syncMusicUi();return}
 releaseMusic();selectedTurkuTrack=track;setGameBgMode('custom');const attempt=musicAttempt;turkuLoading=true;musicName=track.title;musicMessage='Yükleniyor…';syncMusicUi();if($('tbNowTitle'))$('tbNowTitle').textContent=track.title;if($('tbNowStatus'))$('tbNowStatus').textContent=musicMessage;
 try{const res=await fetch('/api/turkubox-audio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:track.id,accessPass})});if(!res.ok)throw Error('Parça alınamadı.');const blob=await res.blob();if(attempt!==musicAttempt)return;musicUrl=URL.createObjectURL(blob);selectedMusicLink=musicUrl;p.src=musicUrl;p.loop=!queued;syncGameMelody();turkuLoading=false;try{await p.play();if(attempt!==musicAttempt)return;musicMessage='Çalıyor';closeDialog()}catch{musicMessage='Parça hazır. Oynat düğmesine tekrar dokun.';toast(musicMessage)}
 }catch(e){if(attempt===musicAttempt){musicMessage=e.message;toast(musicMessage)}}finally{if(attempt===musicAttempt){turkuLoading=false;syncMusicUi();if($('tbNowStatus'))$('tbNowStatus').textContent=musicMessage;if($('tbNowPlay'))$('tbNowPlay').textContent=p.paused?'▶ MÜZİK AÇ':'MÜZİK KAPAT';}}
}

// Keep YouTube in its own user-controlled window, never an overlay on the table.
function musicSourceOpen(){try{return !!musicSourceWindow&&!musicSourceWindow.closed}catch{return false}}
function isYouTubeSource(input){
 try{const u=new URL(input);return u.protocol==='https:'&&['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be','www.youtube-nocookie.com'].includes(u.hostname.toLowerCase())&&!u.username&&!u.password&&!u.port}catch{return false}
}
function youtubeWindowFeatures(){
 const screen=window.screen||{},mobile=window.matchMedia?.('(pointer: coarse) and (max-width: 900px)')?.matches;
 if(mobile)return '';
 const wa=screen.availWidth||window.innerWidth||1280,ha=screen.availHeight||window.innerHeight||800;
 const width=Math.min(440,Math.max(240,wa-24)),height=Math.min(560,Math.max(250,ha-100));
 const left=Math.max(0,wa-width-16)+(screen.availLeft||0),top=(screen.availTop||0)+12;
 return 'popup=yes,width='+width+',height='+height+',left='+left+',top='+top+',resizable=yes,scrollbars=yes';
}
function checkMusicDetached(){
 if(musicSourceWindow&&!musicSourceOpen()){
  if(musicSourceWatch!==null)clearInterval(musicSourceWatch);
  musicSourceWatch=null;musicSourceWindow=null;
  if(isYouTubeSource(selectedMusicLink))musicExternalDetached=true;
 }
 return musicExternalDetached;
}
// Android's media card is rendered by the OS. The web Media Session API
// supports metadata/play/pause/stop, but does not offer custom volume actions.
async function resumeNativeAudio(){
 const p=$('musicPlayer'),track=tableMusicMode()?room.tableMusic:null;
 if(nativeSharedPaused){nativeSharedPaused=false;if(track&&sharedMusicKey!==room.id+':'+track.id){syncTableMusic(true);return}}
 if(!musicUrl||!p?.src)return;
 try{if(track?.kind==='upload'&&sharedPlayback)syncSharedAudioTime(track,p);await p.play();if(track&&sharedPlayback){sharedBlocked=false;musicMessage='Masa müziği çalıyor'}else musicMessage='Çalıyor';syncMusicUi()}catch{if(track&&sharedPlayback)markSharedBlocked(track);else toast('Müziği başlatmak için MüzikBox’a dokun.')}
}
function pauseNativeAudio(){
 const p=$('musicPlayer');if(!p||!musicUrl)return;
 if(sharedPlayback&&tableMusicMode())nativeSharedPaused=true;
 p.pause();musicMessage='Duraklatıldı';syncMusicUi();
}
function stopNativeAudio(){
 if(sharedPlayback&&tableMusicMode()){nativeSharedPaused=false;tableMusicMuted=true;syncTableMusic();syncMusicVolumeControls();return}
 setGameBgMode('off');musicMessage='Kapalı';syncMusicUi();
}
function syncNativeMediaSession(){
 if(typeof navigator==='undefined'||!navigator.mediaSession)return;
 const session=navigator.mediaSession,p=$('musicPlayer');
 const active=!!musicUrl&&!!p?.src&&!$('youtubePlayer')&&!$('radioWidget')&&!musicSourceOpen()&&!musicExternalDetached;
 if(!active){
  if(nativeSessionEnabled){nativeSessionEnabled=false;nativeSessionTitle='';try{session.playbackState='none';session.metadata=null}catch{}for(const action of ['play','pause','stop'])try{session.setActionHandler(action,null)}catch{}}
  return;
 }
 if(!nativeSessionEnabled){nativeSessionEnabled=true;for(const [action,handler] of [['play',resumeNativeAudio],['pause',pauseNativeAudio],['stop',stopNativeAudio]])try{session.setActionHandler(action,handler)}catch{}}
 const title=musicName||'Kahve Zamanı',kind=sharedPlayback&&tableMusicMode()?'Masa müziği':'Self müziğim',key=title+'|'+kind;
 if(nativeSessionTitle!==key&&typeof MediaMetadata!=='undefined'){nativeSessionTitle=key;try{session.metadata=new MediaMetadata({title,artist:'Kahve Zamanı',album:kind,artwork:[{src:'/icon-192.png',sizes:'192x192',type:'image/png'},{src:'/icon-512.png',sizes:'512x512',type:'image/png'}]})}catch{}}
 try{session.playbackState=p.paused?'paused':'playing'}catch{}
}
// The floating player remains outside the frequently redrawn game DOM.
// Its location is stored as fractions of the available screen, so rotation
// and changes in viewport size cannot leave it off-screen.
function musicBubbleBounds(view,box,pad=6){
 const left=view.x+pad,top=view.y+pad;
 return {left,top,right:Math.max(left,view.x+view.width-box.width-pad),bottom:Math.max(top,view.y+view.height-box.height-pad)};
}
function musicBubblePoint(bounds,position){
 const clamp=v=>Math.max(0,Math.min(1,Number.isFinite(v)?v:0));
 return {left:bounds.left+(bounds.right-bounds.left)*clamp(position.x),top:bounds.top+(bounds.bottom-bounds.top)*clamp(position.y)};
}
function musicBubbleFraction(bounds,left,top){
 const clamp=v=>Math.max(0,Math.min(1,v));
 return {x:bounds.right===bounds.left?0:clamp((left-bounds.left)/(bounds.right-bounds.left)),y:bounds.bottom===bounds.top?0:clamp((top-bounds.top)/(bounds.bottom-bounds.top))};
}
function currentMusicBubbleBounds(bubble){
 const v=window.visualViewport,view={x:v?.offsetLeft||0,y:v?.offsetTop||0,width:v?.width||document.documentElement.clientWidth,height:v?.height||window.innerHeight};
 return musicBubbleBounds(view,bubble.getBoundingClientRect());
}
function positionMusicBubble(){
 const bubble=$('gameMusicBubble');if(!bubble||bubble.hidden||musicBubbleDrag||!bubble.getBoundingClientRect().width)return;
 const p=musicBubblePoint(currentMusicBubbleBounds(bubble),musicBubblePosition);
 bubble.style.left=p.left+'px';bubble.style.top=p.top+'px';
}
function saveMusicBubblePosition(){try{localStorage.setItem('kahve.musicBubblePosition',JSON.stringify(musicBubblePosition))}catch{}}
function bindMusicBubbleDrag(){
 const bubble=$('gameMusicBubble'),handle=$('bubbleDragHandle');
 if(!bubble||!handle)return;
 try{const p=JSON.parse(localStorage.getItem('kahve.musicBubblePosition'));if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y))musicBubblePosition={x:Math.max(0,Math.min(1,p.x)),y:Math.max(0,Math.min(1,p.y))}}catch{}
 // Only the marked handle starts dragging. The native slider and mute
 // button retain their ordinary touch interactions.
 handle.addEventListener('pointerdown',e=>{
  if(e.button!==0||musicBubbleDrag)return;
  const rect=bubble.getBoundingClientRect();musicBubbleDrag={id:e.pointerId,dx:e.clientX-rect.left,dy:e.clientY-rect.top};
  try{handle.setPointerCapture(e.pointerId)}catch{}
  bubble.classList.add('music-bubble-dragging');e.preventDefault();e.stopPropagation();
 });
 handle.addEventListener('pointermove',e=>{
  const drag=musicBubbleDrag;if(!drag||drag.id!==e.pointerId)return;
  const bounds=currentMusicBubbleBounds(bubble);musicBubblePosition=musicBubbleFraction(bounds,e.clientX-drag.dx,e.clientY-drag.dy);
  const p=musicBubblePoint(bounds,musicBubblePosition);bubble.style.left=p.left+'px';bubble.style.top=p.top+'px';e.preventDefault();e.stopPropagation();
 });
 const end=e=>{if(musicBubbleDrag?.id!==e.pointerId)return;musicBubbleDrag=null;bubble.classList.remove('music-bubble-dragging');saveMusicBubblePosition();positionMusicBubble();e.stopPropagation()};
 for(const event of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(event,end);
 handle.addEventListener('keydown',e=>{
  const change={ArrowLeft:[-18,0],ArrowRight:[18,0],ArrowUp:[0,-18],ArrowDown:[0,18]}[e.key];if(!change)return;
  e.preventDefault();const b=currentMusicBubbleBounds(bubble),p=musicBubblePoint(b,musicBubblePosition);musicBubblePosition=musicBubbleFraction(b,p.left+change[0],p.top+change[1]);positionMusicBubble();saveMusicBubblePosition();
 });
 window.addEventListener('resize',positionMusicBubble);window.visualViewport?.addEventListener('resize',positionMusicBubble);window.visualViewport?.addEventListener('scroll',positionMusicBubble);
}
function syncGameMusicBubble(){
 const bubble=$('gameMusicBubble');if(!bubble)return;
 const track=tableMusicMode()?room.tableMusic:null;
 const external=musicSourceOpen()||musicExternalDetached||!!$('radioWidget');
 const active=turkuLoading||external||!!$('youtubePlayer')||!!musicUrl;
 bubble.hidden=!(active||track);
 $('bubbleMusicTitle').textContent=track?.title||musicName||'Müzik';
 $('bubbleMusicMode').textContent=track?(tableMusicMuted?'Masa · sessiz':nativeSharedPaused?'Masa · duraklatıldı':sharedBlocked?'Masa · dinlemek için dokun':'Masa müziği'):'Self müziğim';
 $('bubbleMusicRetry').hidden=!(track&&sharedBlocked&&!tableMusicMuted);
 $('bubbleMusicSource').hidden=!external;bubble.classList.toggle('external-music',external);
 positionMusicBubble();
}
function syncMusicUi(){
 checkMusicDetached();
 const source=musicSourceOpen(),active=turkuLoading||source||!!$('youtubePlayer')||!!$('radioWidget')||!!musicUrl&&!$('musicPlayer').paused;
 const mini=$('musicMini');if(mini){mini.hidden=!active&&!musicExternalDetached;mini.title=musicExternalDetached?'YouTube pencere ve PiP yardımı':source?'Müzik penceresine dön':'Müzik oynatıcısını aç';}
 const header=$('headerMusicToggle');if(header)header.textContent=musicExternalDetached?'MÜZİK KONTROL':active?'MÜZİK KAPAT':'MÜZİK AÇ';const tableToggle=$('tableMusicToggle'),tableControl=$('tableMusicControl');if(tableToggle)tableToggle.textContent=musicExternalDetached?'Müzik kontrol':active?'Müzik kapat':'Müzik aç';if(tableControl)tableControl.hidden=!active&&!musicExternalDetached;if(typeof tableMusicMode==='function'&&tableMusicMode()&&room.tableMusic){if(tableToggle)tableToggle.textContent=tableListenLabel();if(header)header.textContent=tableListenLabel()}if(typeof syncMusicVolumeControls==='function')syncMusicVolumeControls();if(typeof updateTableMusicUI==='function')updateTableMusicUI();if(typeof syncNativeMediaSession==='function')syncNativeMediaSession();if(typeof syncGameMusicBubble==='function')syncGameMusicBubble();
}
function focusMusicSource(){if(!musicSourceOpen())return false;try{musicSourceWindow.focus();closeDialog();return true}catch{return false}}
function openYoutubeBox(url=DEFAULT_MUSIC_URL){
 // onclick passes an event; only explicitly supplied official YouTube URLs are accepted.
 const explicit=typeof url==='string'&&isYouTubeSource(url)&&url!==DEFAULT_MUSIC_URL;
 url=explicit?url:DEFAULT_MUSIC_URL;
 if(!explicit&&checkMusicDetached()){syncMusicUi();return externalMusicControls()}
 if(!explicit&&isYouTubeSource(selectedMusicLink)&&focusMusicSource())return;
 if(typeof tbQueue!=='undefined')tbQueue=[];selectedTurkuTrack=null;
 return openTurkuSource(url,'YouTube');
}
// The official website cannot notify another tab when playback starts; a chosen
// video link can instead play in the official embedded player in this same page.
function musicBoxDialog(){return turkuBoxDialog()}
function youtubeOptionsDialog(){
 const existing=youtubeId(selectedMusicLink);
 dialog('<h2>♫ MüzikBox</h2><div class="stack"><label for="musicBoxSearch">YouTube’da sanatçı veya parça ara</label><input id="musicBoxSearch" type="search" placeholder="Sanatçı veya parça adı" maxlength="150"><button id="musicSearchYoutube" class="secondary">YouTube’da ara (ayrı sekme)</button><label for="musicBoxVideo">YouTube video bağlantısı</label><input id="musicBoxVideo" type="url" placeholder="https://youtu.be/…" value="'+esc(existing?selectedMusicLink:'')+'"><button id="musicBoxPlay" class="primary">▶ Masada oynat</button><p class="muted">YouTube’da bulduğun videonun Paylaş → Bağlantıyı kopyala seçeneğini kullan. Linki buraya yapıştır; oynatıcı masanın yanında kalır. Durdur’un yanındaki Küçült düğmesiyle müziği kesmeden daha küçük hale getirebilirsin. YouTube’un kendi sekmesinden otomatik dönüş mümkün değildir.</p><button id="musicBoxArchive" class="secondary">TürküBox · arşiv ve ses dosyaları</button><button id="musicBoxSettings" class="subtle">Diğer müzik ayarları</button><button id="musicBoxBack" class="subtle">Masaya dön</button></div>');
 bind('musicSearchYoutube',()=>{const q=$('musicBoxSearch').value.trim();tableMusicMode()?window.open(q?'https://www.youtube.com/results?search_query='+encodeURIComponent(q):DEFAULT_MUSIC_URL,'_blank','noopener,noreferrer'):openYoutubeBox(q?'https://www.youtube.com/results?search_query='+encodeURIComponent(q):DEFAULT_MUSIC_URL)});
 bind('musicBoxPlay',()=>{const id=youtubeId($('musicBoxVideo').value);if(!id)return toast('Geçerli bir YouTube video bağlantısı yapıştır.');if(tableMusicMode())return chooseTableTrack({provider:'youtube',value:id,title:'YouTube'});if(!room)musicListenMode='self';selectedTurkuTrack=null;playYoutubeInTable(id)});
 bind('musicBoxArchive',turkuBoxDialog);bind('musicBoxSettings',()=>musicDialog());bind('musicBoxBack',closeDialog);
}
function loadYoutubeApi(){
 if(window.YT?.Player)return Promise.resolve(window.YT);
 if(youtubeApiPromise)return youtubeApiPromise;
 youtubeApiPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';script.async=true;
  const timer=setTimeout(()=>{script.remove();reject(new Error('YouTube API zaman aşımı'))},12000);
  window.onYouTubeIframeAPIReady=()=>{clearTimeout(timer);if(window.YT?.Player)resolve(window.YT);else reject(new Error('YouTube API kullanılamıyor'))};
  script.onerror=()=>{clearTimeout(timer);script.remove();reject(new Error('YouTube API yüklenemedi'))};
  document.head.append(script);
 }).catch(e=>{youtubeApiPromise=null;throw e});
 return youtubeApiPromise;
}
// Resizing only affects layout: the live iframe and game session stay mounted.
function setMusicDockSize(size){
 const dock=$('youtubeDock'),button=$('resizeYoutubeDock');
 if(!dock)return;
 const compact=size==='auto'||size==='mini',mini=size==='mini';
 dock.classList.remove('youtube-compact','youtube-minimized');
 if(compact)dock.classList.add('youtube-compact');
 if(mini)dock.classList.add('youtube-minimized');
 document.body.classList.remove('youtube-player-compact','youtube-player-minimized');
 if(compact)document.body.classList.add('youtube-player-compact');
 if(mini)document.body.classList.add('youtube-player-minimized');
 if(button){
  button.hidden=!$('youtubePlayer');
  button.textContent=mini?'+ Büyüt':'− Küçült';
  button.setAttribute('aria-pressed',String(mini));
  button.setAttribute('aria-label',mini?'Müzik çaları büyüt':'Müzik çaları küçült');
  button.title=mini?'Müzik çaları büyüt':'Müziği kesmeden küçült';
 }
}
function toggleMusicDockSize(){
 if(!$('youtubePlayer'))return;
 const dock=$('youtubeDock');
 youtubeDockManualResize=true;
 setMusicDockSize(dock.classList.contains('youtube-minimized')?'normal':'mini');
}
function inlineYoutubeState(state,attempt){
 if(attempt!==musicAttempt||!$('youtubePlayer'))return;
 if(state===1){
  if(!youtubeDockManualResize)setMusicDockSize('auto');musicMessage='Çalıyor · masada';
 }else if(state===2){musicMessage='Duraklatıldı'}else if(state===0){musicMessage='Video bitti'}
 const status=$('youtubeStatus');if(status)status.textContent=musicMessage;
 syncMusicUi();
}
function playYoutubeInTable(id,title='YouTube',options={}){
 if(!/^[A-Za-z0-9_-]{11}$/.test(id))return toast('YouTube bağlantısı geçersiz.');
 releaseMusic();setGameBgMode('custom');const attempt=musicAttempt;
 selectedMusicLink='https://www.youtube.com/watch?v='+id;musicName=title;musicMessage='YouTube yükleniyor…';
 if(!options.shared)try{localStorage.setItem('kahve.youtubeVideo',selectedMusicLink)}catch{}
 const dock=$('youtubeDock'),frame=document.createElement('iframe');
 dock.classList.remove('radio-dock','youtube-compact');dock.classList.add('youtube-inline');document.body.classList.add('has-youtube-player');dock.hidden=false;
 $('mediaDockTitle').textContent='MüzikBox';$('youtubeStatus').textContent='Oynat düğmesine dokun.';$('youtubeStatus').hidden=false;
 $('youtubeExternal').href=selectedMusicLink;$('youtubeExternal').hidden=false;
 frame.id='youtubePlayer';frame.title='YouTube video oynatıcı';frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';
 dock.querySelector('.youtube-frame').append(frame);
 youtubeDockManualResize=false;setMusicDockSize('normal');
 if(!options.shared)closeDialog();frame.src='https://www.youtube.com/embed/'+id+'?enablejsapi=1&playsinline=1&autoplay=1&origin='+encodeURIComponent(location.origin)+(options.shared?'&loop=1&playlist='+id:'');
 syncMusicUi();
 loadYoutubeApi().then(YT=>{
  if(attempt!==musicAttempt||$('youtubePlayer')!==frame)return;
  inlineYoutubePlayer=new YT.Player(frame,{events:{
   onReady:e=>{if(attempt!==musicAttempt)return;applyMusicVolume(e.target);if(options.shared){try{e.target.seekTo(elapsedTableTrack(options.shared,e.target.getDuration?.()),true);e.target.playVideo()}catch{}}inlineYoutubeState(e.target.getPlayerState?.(),attempt)},
   onStateChange:e=>{if(options.shared&&e.data===1&&attempt===musicAttempt){sharedBlocked=false;updateTableMusicUI()}inlineYoutubeState(e.data,attempt)},
   onAutoplayBlocked:()=>{if(attempt===musicAttempt){$('youtubeStatus').textContent='Başlatmak için videodaki ▶ düğmesine dokun.';if(options.shared)markSharedBlocked(options.shared)}},
   onError:()=>{if(attempt===musicAttempt){musicMessage='Bu video masada oynatılamıyor.';$('youtubeStatus').textContent=musicMessage+' YouTube’da açabilir veya başka video seçebilirsin.';syncMusicUi()}}
  }});
 }).catch(()=>{if(attempt===musicAttempt)$('youtubeStatus').textContent='Videonun kendi oynat düğmesini kullan. İstersen Küçült’e dokun.'});
 return true;
}
function externalMusicControls(){
 dialog('<h2>YouTube · MüzikBox</h2><div class="stack"><p>YouTube oyun dışında açıldı. Tarayıcı güvenliği nedeniyle bu pencerenin hâlâ açık olup olmadığını veya müziği kontrol edemiyoruz.</p><p>Bilgisayarda videoyu oynat, tarayıcının resim içinde resim (PiP) seçeneğini kullan veya YouTube penceresini elle küçült. Telefonda YouTube’un PiP izni varsa ana ekrana dönüp oyunu aç.</p><p class="muted">Müziği durdurmak için YouTube’u kendi penceresinden kapat. Aşağıdaki düğme yalnızca oyun içindeki küçük simgeyi gizler.</p><button id="externalPaste" class="primary">Video bağlantısını masada oynat</button><button id="externalNew" class="secondary">Yeni YouTube penceresi aç</button><button id="externalHide" class="secondary">Müzik simgesini gizle</button><button id="externalBack" class="subtle">Oyuna dön</button></div>');
 bind('externalPaste',musicBoxDialog);
 bind('externalNew',()=>{musicExternalDetached=false;openTurkuSource(DEFAULT_MUSIC_URL,DEFAULT_MUSIC_NAME)});
 bind('externalHide',()=>{musicExternalDetached=false;musicMessage='Kapalı';syncMusicUi();closeDialog()});
 bind('externalBack',closeDialog);
}
function showMusicSourceHelp(url){
 dialog('<h2>YouTube’u ayrı aç</h2><div class="stack"><p>Tarayıcı küçük pencerenin açılmasını engelledi. Aşağıdaki bağlantıyı kullan, parçanı seç ve oyuna geri dön.</p><a class="tb-source" target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">Müzik kaynağını aç</a><p class="muted">YouTube veya tarayıcı resim içinde resim (PiP) seçeneğini destekliyorsa videoyu küçük pencereye alabilirsin. Desteklemiyorsa ayrı sekme/pencere kullan.</p><button id="closeMusicHelp" class="subtle">Oyuna dön</button></div>');bind('closeMusicHelp',closeDialog);
}
function openPreviousMusicSource(){if(typeof tbQueue!=='undefined')tbQueue=[];selectedTurkuTrack=null;return openTurkuSource(DEFAULT_MUSIC_URL,DEFAULT_MUSIC_NAME)}
function openTurkuSource(url,title){
 const video=isYouTubeSource(url)?youtubeId(url):null;if(video)return playYoutubeInTable(video,title);
 releaseMusic();setGameBgMode('custom');selectedMusicLink=url;musicName=title;
 const youtube=isYouTubeSource(url);let w;
 // Popups are compact on desktop; mobile browsers may open a normal tab or the app.
 try{w=window.open('about:blank','_blank',youtube?youtubeWindowFeatures():'');if(w){w.opener=null;w.location.replace(url)}}catch{try{w?.close()}catch{}w=null}
 if(!w){musicMessage='Tarayıcı yeni pencereyi engelledi.';syncMusicUi();showMusicSourceHelp(url);return false}
 musicSourceWindow=w;musicMessage=youtube?'YouTube’da oynat, varsa PiP ile küçült ve oyuna dön.':'Kaynak ayrı pencerede açık.';
 closeDialog();if(youtube)toast(musicMessage);
 musicSourceWatch=setInterval(()=>{if(!musicSourceOpen())syncMusicUi()},1000);syncMusicUi();return true;
}
async function startLocalMusic(){if(typeof tbQueue!=='undefined')tbQueue=[];selectedTurkuTrack=null;releaseMusic();setGameBgMode('custom');selectedMusicLink=LOCAL_MUSIC_URL;musicName=LOCAL_MUSIC_NAME;musicUrl=LOCAL_MUSIC_URL;const p=$('musicPlayer');p.loop=true;p.src=musicUrl;syncGameMelody();try{await p.play();musicMessage='Çalıyor';closeDialog()}catch(e){musicMessage='Müzik açılamadı.';toast(musicMessage)}syncMusicUi();}
async function toggleMusic(){if(typeof tableMusicMode==='function'&&tableMusicMode())return tableListenToggle();if(checkMusicDetached()){syncMusicUi();return externalMusicControls()}if(turkuLoading||musicSourceOpen()||$('youtubePlayer')||$('radioWidget')||musicUrl&&!$('musicPlayer').paused){setGameBgMode('off');musicMessage='Kapalı';closeDialog();syncMusicUi();return}if(selectedTurkuTrack)return playTurkuTrack(selectedTurkuTrack);if(isYouTubeSource(selectedMusicLink)){const id=youtubeId(selectedMusicLink);return id?playYoutubeInTable(id,musicName):musicBoxDialog()}if(selectedMusicLink===LOCAL_MUSIC_URL||selectedMusicLink.startsWith('blob:'))return startLocalMusic();const id=youtubeId(selectedMusicLink);if(id){showYoutube(id);syncMusicUi();return}await playRadio(selectedMusicLink);syncMusicUi();}
function releaseMusic(){musicAttempt++;if(inlineYoutubePlayer){try{inlineYoutubePlayer.destroy()}catch{}inlineYoutubePlayer=null}const dock=$('youtubeDock');dock?.classList?.remove('youtube-inline','youtube-compact','youtube-minimized','radio-dock');document.body?.classList?.remove('has-youtube-player','youtube-player-compact','youtube-player-minimized');youtubeDockManualResize=false;if($('resizeYoutubeDock'))$('resizeYoutubeDock').hidden=true;if($('youtubeStatus'))$('youtubeStatus').hidden=true;if($('youtubeExternal'))$('youtubeExternal').hidden=true;musicExternalDetached=false;turkuLoading=false;if(musicSourceWatch!==null){clearInterval(musicSourceWatch);musicSourceWatch=null}if(musicSourceOpen()){try{musicSourceWindow.close()}catch{}}musicSourceWindow=null;const p=$('musicPlayer');p.onloadedmetadata=null;p.pause();p.removeAttribute('src');p.load();if(musicUrl.startsWith('blob:'))URL.revokeObjectURL(musicUrl);musicUrl='';$('youtubePlayer')?.remove();$('radioWidget')?.remove();$('youtubeDock').hidden=true;syncMusicUi();}
function youtubeId(input){
 try{const u=new URL(input.trim());if(u.protocol!=='https:'&&u.protocol!=='http:')return null;let id=null;const h=u.hostname.toLowerCase();if(h==='youtu.be')id=u.pathname.split('/')[1];else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','www.youtube-nocookie.com'].includes(h)){id=u.searchParams.get('v')||(/^\/(?:embed|shorts|live)\//.test(u.pathname)?u.pathname.split('/')[2]:null)}return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:null}catch{return null}
}
function publicRadio(input){
 try{const u=new URL(input.trim());if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.href.length<=600&&/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(u.hostname)&&!/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)&&!/[.](?:local|localhost|internal|lan|home|test|invalid)$/i.test(u.hostname))return u.href}catch{}return null;
}
function showYoutube(id){
 if(!/^[A-Za-z0-9_-]{11}$/.test(id))return toast('YouTube bağlantısı geçersiz.');
 selectedTurkuTrack=null;return playYoutubeInTable(id,'YouTube');
}
function isYonRadio(input){
 try{const u=new URL(input),host=u.hostname.toLowerCase();return host==='yonradyo.com.tr'||host==='www.yonradyo.com.tr'||u.href===YON_RADIO_STREAM}catch{return false}
}
function showRadioWidget(){
 releaseMusic();setGameBgMode('radio');selectedMusicLink=YON_RADIO_URL;musicName='Yön Radyo';musicMessage='Doğrudan yayın açılamadı. Alternatif oynatıcıdaki oynat düğmesine dokun.';
 const dock=$('youtubeDock');dock.hidden=false;dock.classList.add('radio-dock');$('mediaDockTitle').textContent='Yön Radyo · Canlı';
 const frame=document.createElement('iframe');frame.id='radioWidget';frame.setAttribute('sandbox','allow-scripts allow-same-origin');frame.title='Yön Radyo alternatif canlı oynatıcısı';frame.allow='autoplay';frame.referrerPolicy='strict-origin-when-cross-origin';frame.src=YON_RADIO_WIDGET;
 dock.querySelector('.youtube-frame').append(frame);closeDialog();if(typeof syncMusicUi==='function')syncMusicUi();toast(musicMessage);
}
async function playRadio(url,isDefault=false){
 radioFallbackAvailable=false;const station=isDefault||isYonRadio(url),valid=publicRadio(station?YON_RADIO_STREAM:url);if(!valid)return toast('Herkese açık, güvenli HTTPS bağlantısı gir.');
 releaseMusic();setGameBgMode(station?'radio':'custom');const attempt=musicAttempt;
 selectedMusicLink=station?YON_RADIO_URL:valid;musicUrl=valid;musicName=station?'Yön Radyo':new URL(valid).hostname;musicMessage='Yayına bağlanılıyor…';
 if($('musicStatus'))$('musicStatus').textContent=musicMessage;
 const p=$('musicPlayer');p.loop=false;p.src=valid;syncGameMelody();
 let timeout;
 try{
  await Promise.race([p.play(),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Yayın zaman aşımı')),6500)})]);
  if(musicAttempt!==attempt)return;musicMessage='Çalıyor';toast(musicName+' çalıyor.');if(typeof dlg!=='undefined'&&dlg.open)closeDialog();if(typeof syncMusicUi==='function')syncMusicUi();
 }catch(e){
  if(musicAttempt!==attempt)return;
  if(station){p.pause();radioFallbackAvailable=true;musicMessage='Yön Radyo doğrudan yayını açılamadı. Yeniden deneyebilir veya aşağıdaki site içi alternatif oynatıcıyı kullanabilirsin.';toast(musicMessage);if($('musicStatus'))musicDialog();return}
  p.pause();musicMessage=e.name==='NotAllowedError'?'Başlatmak için Oynat düğmesine dokun.':'Yayın açılamadı. Bağlantı doğrudan ses akışı olmayabilir.';toast(musicMessage);
 }finally{clearTimeout(timeout)}
 if($('musicStatus'))$('musicStatus').textContent=musicMessage;
}
function playSharedMusic(music){
 if(!confirm('Bu dış kaynağa bağlanılsın mı? Servis bağlantı ve cihaz bilgilerini görebilir.'))return;
 if(music.provider==='youtube')showYoutube(music.value);else if(music.provider==='radio')playRadio(music.value);
}
function musicDialog(edit=false){
 const p=$('musicPlayer'),yt=!!$('youtubePlayer'),widget=!!$('radioWidget'),displayLink=selectedMusicLink.startsWith('blob:')?'Cihazdaki ses dosyası':selectedMusicLink;
 dialog('<h2>Müzik</h2><div class="stack music-menu"><button id="openYoutubeBox" class="primary">♫ YouTube’u aç</button><button id="openTurkubox" class="secondary">TürküBox arşivi / dosya yükle</button><small class="muted">YouTube bağlantısını MüzikBox’a yapıştırarak masada oynat. YouTube’un kendi sitesinde arama ayrı sekmede açılır. Masada oynatılan müziğin sesini kaydırıcıyla ayarla; ayrı açılan kaynağın sesi kendi oynatıcısından değiştirilir.</small><div class="music-source"><strong>♫ '+esc(musicName)+'</strong><small id="musicStatus">'+esc(musicMessage||'Oynatmaya hazır')+'</small></div><label for="musicLink">Müzik URL’si</label><input id="musicLink" type="url" value="'+esc(displayLink)+'" maxlength="600" '+(edit?'':'readonly')+'><div class="row"><button id="pauseMusic" class="primary grow">'+(widget?'Durdur':yt?'Oynatıcıya dön':p.paused?'▶ MÜZİK AÇ':'MÜZİK KAPAT')+'</button><button id="changeMusic" class="secondary grow">'+(edit?'Kaydet':'Değiştir')+'</button></div>'+(radioFallbackAvailable&&!edit&&!widget?'<button id="radioFallback" class="secondary">Site içinde alternatif radyo oynatıcısını aç</button>':'')+(edit?'<button id="chooseMusic" class="secondary">Cihazdan müzik seç</button><button id="defaultRadio" class="subtle">Kahve Zamanı müziğine dön</button><button id="previousMusic" class="subtle">Önceki YouTube bağlantısı</button>'+(room?'<button id="shareMusic" class="subtle">Bağlantıyı odaya öner</button>':''):'')+''+musicVolumeMarkup('musicVolume')+'<a id="externalMusic" href="'+esc(selectedMusicLink===YON_RADIO_URL?YON_RADIO_SITE:publicRadio(selectedMusicLink)||YON_RADIO_SITE)+'" target="_blank" rel="noopener noreferrer">Kaynağın kendi sitesi</a><button id="closeMusic" class="subtle">Oyuna dön</button></div>');
 bind('openTurkubox',turkuBoxDialog);bind('openYoutubeBox',youtubeOptionsDialog);
 const save=()=>{
  const val=$('musicLink').value.trim(),id=youtubeId(val),url=publicRadio(val);
  if(!id&&!url){toast('Geçerli YouTube veya HTTPS yayın adresi gir.');return false}
  selectedTurkuTrack=null;releaseMusic();radioFallbackAvailable=false;selectedMusicLink=id?'https://www.youtube.com/watch?v='+id:isYonRadio(url)?YON_RADIO_URL:url;musicName=id?(selectedMusicLink===DEFAULT_MUSIC_URL?DEFAULT_MUSIC_NAME:'YouTube'):isYonRadio(url)?'Yön Radyo':new URL(url).hostname;musicMessage='Oynatmaya hazır';setGameBgMode(isYonRadio(url)?'radio':'custom');return true;
 };
 bind('changeMusic',()=>{if(!edit){musicDialog(true);$('musicLink').focus();return}if(save())musicDialog()});
 bind('radioFallback',showRadioWidget);bind('chooseMusic',()=>$('musicFile').click());bind('previousMusic',()=>{selectedTurkuTrack=null;releaseMusic();selectedMusicLink=PREVIOUS_MUSIC_URL;musicName='YouTube · Türküler';musicMessage='Oynatmaya hazır';musicDialog()});
 bind('defaultRadio',()=>{selectedTurkuTrack=null;releaseMusic();selectedMusicLink=LOCAL_MUSIC_URL;musicName=LOCAL_MUSIC_NAME;musicMessage='Oynatmaya hazır';musicDialog()});
 bind('pauseMusic',async()=>{
  if(edit&&!save())return;
  if(selectedTurkuTrack){if(!p.paused||musicSourceOpen()){setGameBgMode('off');closeDialog();return}return playTurkuTrack(selectedTurkuTrack)}
  if(widget&&!edit){releaseMusic();radioFallbackAvailable=false;musicMessage='Duraklatıldı';musicDialog();return}
  if(yt&&!edit){closeDialog();return}
  const id=youtubeId(selectedMusicLink);
  if(tableMusicMode()){if(id)return chooseTableTrack({provider:'youtube',value:id,title:musicName});const url=publicRadio(isYonRadio(selectedMusicLink)?YON_RADIO_STREAM:selectedMusicLink);if(url&&!isYouTubeSource(url))return chooseTableTrack({provider:'radio',value:url,title:musicName});return youtubeOptionsDialog()}
  if(isYouTubeSource(selectedMusicLink)){if(focusMusicSource())return;return id?playYoutubeInTable(id,musicName):musicBoxDialog();}
  if(selectedMusicLink===LOCAL_MUSIC_URL){if(!p.paused){setGameBgMode('off');closeDialog();return}return startLocalMusic();}
  if(id)return showYoutube(id);
  if(radioFallbackAvailable||!musicUrl||musicUrl!==(isYonRadio(selectedMusicLink)?YON_RADIO_STREAM:selectedMusicLink)){await playRadio(selectedMusicLink,isYonRadio(selectedMusicLink))}
  else if(p.paused){try{await p.play();musicMessage='Çalıyor';closeDialog()}catch{musicMessage='Yayın açılamadı.'}}
  else{setGameBgMode('off');musicMessage='Kapalı';closeDialog()}
  if($('musicStatus'))musicDialog();
 });
 bind('closeMusic',closeDialog);
 bind('shareMusic',async()=>{const val=$('musicLink').value,id=youtubeId(val),value=id||publicRadio(val);if(!value)return toast('Geçerli bağlantı gir.');if(!confirm('Bu bağlantı odadaki kişilere önerilsin mi?'))return;if(await doAction('music-share',{provider:id?'youtube':'radio',value})){closeDialog();toast('Öneri gönderildi.')}});
}
$('musicPlayer').volume=gameBgVolume;
$('dockVolumeHost').innerHTML=musicVolumeMarkup('dockMusicVolume');
$('bubbleMusicBox').onclick=()=>musicBoxDialog();
$('bubbleMusicRetry').onclick=()=>tableListenToggle();
$('bubbleMusicSource').onclick=()=>{if(focusMusicSource())return;if($('radioWidget')){$('youtubeDock').hidden=false;return}externalMusicControls()};
bindMusicBubbleDrag();syncMusicVolumeControls();
document.addEventListener('input',e=>{if(e.target.matches?.('[data-music-volume]'))setMusicVolume(Number(e.target.value))});
document.addEventListener('click',e=>{
 const b=e.target.closest?.('[data-listen-mode],[data-table-listen],[data-table-stop],[data-music-mute]');if(!b||b.disabled)return;
 if(b.hasAttribute('data-music-mute'))toggleMusicMute();
 else if(b.hasAttribute('data-listen-mode'))chooseMusicMode(b.dataset.listenMode);
 else if(b.hasAttribute('data-table-listen'))tableListenToggle();
 else if(b.hasAttribute('data-table-stop')&&room)doAction('table-music-stop');
});
$('musicPlayer').addEventListener('error',()=>{if(musicUrl){musicMessage='Yayın kullanılamıyor; Oynat ile yeniden dene veya kaynağın kendi sitesini aç.';if($('musicStatus'))$('musicStatus').textContent=musicMessage}});
$('resizeYoutubeDock').onclick=toggleMusicDockSize;
$('closeYoutubeDock').onclick=()=>{if(tableMusicMode()){tableMusicMuted=true;syncTableMusic();syncMusicVolumeControls();return}setGameBgMode('off');musicMessage='Kapalı';syncMusicUi()};
$('musicMini').onclick=()=>{if(checkMusicDetached()){syncMusicUi();return externalMusicControls()}if(focusMusicSource())return;if(selectedTurkuTrack){turkuBoxDialog();return}if($('youtubePlayer')||$('radioWidget')){$('youtubeDock').hidden=false;if($('youtubePlayer'))toggleMusicDockSize();return}musicDialog()};
$('headerMusicToggle').onclick=toggleMusic;
$('turkuboxOpen').onclick=()=>musicBoxDialog();
for(const event of ['play','pause','ended'])$('musicPlayer').addEventListener(event,syncMusicUi);
$('musicPlayer').addEventListener('ended',()=>{if(selectedTurkuTrack?.kind==='upload'&&gameBgMode!=='off'){if(!tbQueue.length&&tbRepeatQueue.length)tbQueue=[...tbRepeatQueue];if(tbQueue.length)playTurkuTrack(tbQueue.shift(),true)}});
$('musicFile').onchange=async()=>{const f=$('musicFile').files?.[0];if(!f)return;selectedTurkuTrack=null;releaseMusic();setGameBgMode('custom');musicUrl=URL.createObjectURL(f);selectedMusicLink=musicUrl;musicName=f.name;const p=$('musicPlayer');p.loop=true;p.src=musicUrl;syncGameMelody();try{await p.play();musicMessage='Çalıyor';toast('Müzik çalıyor.')}catch(e){musicMessage='Dosya oynatılamadı.';toast(musicMessage)}$('musicFile').value='';if(dlg.open)closeDialog();syncMusicUi()};
document.addEventListener('visibilitychange',()=>{syncGameMelody();if(document.hidden&&localStream){muted=true;localStream.getAudioTracks().forEach(t=>t.enabled=false);voiceStatus='Arka planda mikrofon kapatıldı.';}else if(!document.hidden&&room){poll();if(localStream)render();}});
window.addEventListener('resize',syncLandscapeLayout);
window.addEventListener('orientationchange',()=>{syncLandscapeLayout();requestAnimationFrame(()=>{syncLandscapeLayout();if(room?.type==='tavla'&&tab==='table'){window.scrollTo({top:0,behavior:'instant'});app.scrollTop=0}})});
window.visualViewport?.addEventListener('resize',syncLandscapeLayout);
window.screen?.orientation?.addEventListener?.('change',()=>requestAnimationFrame(syncLandscapeLayout));
boot();
