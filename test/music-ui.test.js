import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync('worker/client.js','utf8');
const funcs=src.slice(src.indexOf('function publicRadio'),src.indexOf('function playSharedMusic'));
test('fixed official station URL is recognized and failed audio stays put until user explicitly opens a sandboxed player',async()=>{
 const els={musicPlayer:{play:()=>Promise.reject(new Error('offline')),pause(){},load(){},removeAttribute(){}},youtubeDock:{hidden:true,classList:{add(){},remove(){}},querySelector(){return {append(f){els[f.id]=f}}}},mediaDockTitle:{},musicStatus:{}};
 const ctx=vm.createContext({URL,setTimeout,clearTimeout,$:id=>els[id],document:{createElement:()=>({setAttribute(k,v){this[k]=v},remove(){delete els[this.id]}})},releaseMusic:()=>{vm.runInContext("musicAttempt++;musicUrl=''",ctx)},setGameBgMode(){},syncGameMelody(){},closeDialog(){},musicDialog(){},toast(){},YON_RADIO_URL:'https://yonradyo.com.tr/',YON_RADIO_STREAM:'https://stream.radyolarburada.com/radio/8020/yonradyo',YON_RADIO_WIDGET:'https://radiomixer.net/es/tur/ynradyo/embed',musicAttempt:0,selectedMusicLink:'',musicUrl:'',musicName:'',musicMessage:'',radioFallbackAvailable:false});
 vm.runInContext(funcs,ctx);
 assert(vm.runInContext("isYonRadio('https://www.yonradyo.com.tr/')",ctx));
 await vm.runInContext("playRadio(YON_RADIO_URL,true)",ctx);
 assert.equal(ctx.selectedMusicLink,'https://yonradyo.com.tr/');
 assert.equal(els.radioWidget,undefined);assert.equal(ctx.radioFallbackAvailable,true);assert.equal(els.youtubeDock.hidden,true);
 vm.runInContext('showRadioWidget()',ctx);
 assert.equal(els.radioWidget.sandbox,'allow-scripts allow-same-origin');
 assert.equal(els.radioWidget.src,'https://radiomixer.net/es/tur/ynradyo/embed');
 assert.equal(els.youtubeDock.hidden,false);
});
test('successful built-in radio play uses the fixed stream without any alternate widget or page change',async()=>{
 let opened=0,played=0;
 const els={musicPlayer:{play(){played++;return Promise.resolve()},pause(){},load(){},removeAttribute(){}},musicStatus:{},youtubeDock:{hidden:true}};
 const ctx=vm.createContext({URL,setTimeout,clearTimeout,$:id=>els[id],releaseMusic:()=>{vm.runInContext("musicAttempt++;musicUrl=''",ctx)},setGameBgMode(){},syncGameMelody(){},closeDialog(){opened++},musicDialog(){opened++},toast(){},YON_RADIO_URL:'https://yonradyo.com.tr/',YON_RADIO_STREAM:'https://stream.radyolarburada.com/radio/8020/yonradyo',YON_RADIO_WIDGET:'https://radiomixer.net/es/tur/ynradyo/embed',musicAttempt:0,selectedMusicLink:'',musicUrl:'',musicName:'',musicMessage:'',radioFallbackAvailable:false});
 vm.runInContext(funcs,ctx);
 await vm.runInContext("playRadio(YON_RADIO_URL,true)",ctx);
 assert.equal(played,1);assert.equal(opened,0);assert.equal(ctx.musicMessage,'Çalıyor');
 assert.equal(ctx.selectedMusicLink,'https://yonradyo.com.tr/');
 assert.equal(els.musicPlayer.src,'https://stream.radyolarburada.com/radio/8020/yonradyo');
 assert.equal(ctx.radioFallbackAvailable,false);
});
test('100 radio simulations: success, offline, denied and timeout stay on the current game without auto-opening a widget',async()=>{
 const results={success:0,offline:0,denied:0,timeout:0};
 for(let i=0;i<100;i++){
  const kind=Object.keys(results)[i%4];let closed=0,created=0,paused=0;
  const p={play(){if(kind==='success')return Promise.resolve();if(kind==='timeout')return new Promise(()=>{});let e=new Error(kind);e.name=kind==='denied'?'NotAllowedError':'NotSupportedError';return Promise.reject(e)},pause(){paused++},load(){},removeAttribute(){}};
  const els={musicPlayer:p,musicStatus:{},youtubeDock:{hidden:true}};
  const ctx=vm.createContext({URL,setTimeout:(fn)=>setTimeout(fn,0),clearTimeout,$:id=>els[id],document:{createElement(){created++;return {}}},releaseMusic:()=>{vm.runInContext("musicAttempt++;musicUrl=''",ctx)},setGameBgMode(){},syncGameMelody(){},closeDialog(){closed++},musicDialog(){},toast(){},YON_RADIO_URL:'https://yonradyo.com.tr/',YON_RADIO_STREAM:'https://stream.radyolarburada.com/radio/8020/yonradyo',YON_RADIO_WIDGET:'https://radiomixer.net/es/tur/ynradyo/embed',musicAttempt:0,selectedMusicLink:'',musicUrl:'',musicName:'',musicMessage:'',radioFallbackAvailable:false});
  vm.runInContext(funcs,ctx);
  await vm.runInContext("playRadio(YON_RADIO_URL,true)",ctx);
  assert.equal(closed,0);assert.equal(created,0);assert(els.youtubeDock.hidden);
  assert.equal(ctx.selectedMusicLink,'https://yonradyo.com.tr/');
  if(kind==='success'){assert.equal(ctx.musicMessage,'Çalıyor');assert.equal(ctx.radioFallbackAvailable,false)}
  else{assert.equal(ctx.radioFallbackAvailable,true);assert(paused>0);assert.match(ctx.musicMessage,/açılamadı/)}
  results[kind]++;
 }
 assert.deepEqual(results,{success:25,offline:25,denied:25,timeout:25});
});
test('gold tile stays differentiated from bright red',()=>{
 const css=readFileSync('worker/styles.css','utf8');
 assert.match(css,/color:#f8c400/);assert.match(css,/color:#ef1024/);
});
const musicSourceFuncs=src.slice(src.indexOf('function musicSourceOpen()'),src.indexOf('function publicRadio'));
function sourceSimulation({mobile=false,blocked=false}={}){
 let calls=[],destinations=[],closed=0,focused=0,playerCalls=0,dialogs=[],watch,events,dialogCloses=0;
 const win={closed:false,opener:{},location:{replace(u){destinations.push(u)}},close(){this.closed=true;closed++},focus(){focused++}};
 const classes=()=>{const values=new Set();return {add:(...x)=>x.forEach(v=>values.add(v)),remove:(...x)=>x.forEach(v=>values.delete(v)),contains:x=>values.has(x)}};
 const body={classList:classes()};
 const els={musicMini:{hidden:true},headerMusicToggle:{textContent:'MÜZİK AÇ'},musicPlayer:{paused:true,pause(){},load(){},removeAttribute(){},play(){playerCalls++}},mediaDockTitle:{},resizeYoutubeDock:{hidden:true,setAttribute(k,v){this[k]=v}},youtubeStatus:{},youtubeExternal:{},youtubeDock:{hidden:true,classList:classes(),querySelector(){return {append(f){els[f.id]=f}}}}};
 const YT={Player:class {constructor(frame,args){events=args.events;this.frame=frame}destroy(){delete els.youtubePlayer}getPlayerState(){return -1}}};
 const ctx=vm.createContext({URL,window:{YT,screen:{availWidth:1366,availHeight:768},matchMedia:()=>({matches:mobile}),open:(...args)=>{calls.push(args);return blocked?null:win}},$:id=>els[id],document:{body,createElement(){return {remove(){delete els[this.id]}}}},location:{origin:'https://kahve.example'},localStorage:{setItem(){}},inlineYoutubePlayer:null,youtubeApiPromise:null,youtubeDockManualResize:false,turkuBoxDialog(){dialogs.push('MÜZİK KUTUSU')},musicDialog(){},setInterval:cb=>{watch=cb;return 7},clearInterval(){},musicSourceWindow:null,musicSourceWatch:null,musicExternalDetached:false,selectedTurkuTrack:null,turkuLoading:false,musicAttempt:0,musicName:'YouTube',musicMessage:'',musicUrl:'',selectedMusicLink:'https://www.youtube.com/',DEFAULT_MUSIC_URL:'https://www.youtube.com/',DEFAULT_MUSIC_NAME:'YouTube',LOCAL_MUSIC_URL:'https://local/game-music/folk.mp3',closeDialog(){dialogCloses++},toast(){},dialog:html=>dialogs.push(html),bind(){},esc:String,syncGameMelody(){},setGameBgMode(mode){if(mode==='off')vm.runInContext('releaseMusic()',ctx)}});
 vm.runInContext(musicSourceFuncs+src.slice(src.indexOf('function showYoutube(id)'),src.indexOf('function isYonRadio')),ctx);
 return {ctx,els,win,calls,destinations,dialogs,body,watch:()=>watch?.(),events:()=>events,stats:()=>({closed,focused,playerCalls,dialogCloses})};
}
test('Explicit search opens official YouTube at the desktop upper right in a resizable separate popup, leaving the game unblocked',()=>{
 const s=sourceSimulation();vm.runInContext('openYoutubeBox()',s.ctx);
 assert.equal(s.destinations[0],'https://www.youtube.com/');
 assert.deepEqual(s.calls[0],['about:blank','_blank','popup=yes,width=440,height=560,left=910,top=12,resizable=yes,scrollbars=yes']);
 assert.equal(s.win.opener,null);assert.equal(s.els.youtubeDock.hidden,true);assert.equal(s.els.musicMini.hidden,false);assert.equal(s.els.headerMusicToggle.textContent,'MÜZİK KAPAT');
 assert.equal(s.stats().playerCalls,0);
 vm.runInContext('openYoutubeBox()',s.ctx);assert.equal(s.calls.length,1);assert.equal(s.stats().focused,1);
});
test('mobile uses a separate tab rather than trying to force a floating window; the game remains unchanged',()=>{
 const s=sourceSimulation({mobile:true});vm.runInContext('openYoutubeBox()',s.ctx);
 assert.deepEqual(s.calls[0],['about:blank','_blank','']);assert.equal(s.destinations[0],'https://www.youtube.com/');
 assert.equal(s.els.youtubeDock.hidden,true);assert.equal(s.els.musicMini.hidden,false);
});
test('MÜZİK AÇ opens the selector without leaving the table; chosen videos play in the same page',async()=>{
 const s=sourceSimulation();await vm.runInContext('toggleMusic()',s.ctx);
 assert.equal(s.calls.length,0);assert.match(s.dialogs[0],/MÜZİK KUTUSU/);vm.runInContext('youtubeOptionsDialog()',s.ctx);assert.match(s.dialogs[1],/Masada oynat/);
 vm.runInContext("playYoutubeInTable('AbCdEf12345')",s.ctx);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(s.calls.length,0);assert.equal(s.els.youtubeDock.hidden,false);assert(s.body.classList.contains('has-youtube-player'));
 assert.match(s.els.youtubePlayer.src,/^https:\/\/www.youtube.com\/embed\/AbCdEf12345\?/);
 assert.match(s.els.youtubePlayer.src,/playsinline=1/);assert.equal(s.els.youtubePlayer.referrerPolicy,'strict-origin-when-cross-origin');
 assert(s.stats().dialogCloses>0);assert.equal(s.els.headerMusicToggle.textContent,'MÜZİK KAPAT');
 s.events().onAutoplayBlocked();assert.match(s.els.youtubeStatus.textContent,/dokun/);
 s.events().onStateChange({data:1});
 assert(s.els.youtubeDock.classList.contains('youtube-compact'));assert.match(s.els.youtubeStatus.textContent,/Çalıyor/);
 assert.equal(s.els.youtubeDock.hidden,false);assert.equal(s.calls.length,0);
 await vm.runInContext('toggleMusic()',s.ctx);assert.equal(s.els.youtubeDock.hidden,true);assert(!s.body.classList.contains('has-youtube-player'));assert.equal(s.els.headerMusicToggle.textContent,'MÜZİK AÇ');
});
test('unembeddable video offers official link; a stale callback cannot reopen stopped playback',async()=>{
 const s=sourceSimulation();vm.runInContext("playYoutubeInTable('AbCdEf12345')",s.ctx);
 await new Promise(resolve=>setImmediate(resolve));
 const events=s.events();events.onError();assert.match(s.els.youtubeStatus.textContent,/oynatılamıyor/);assert.equal(s.els.youtubeExternal.href,'https://www.youtube.com/watch?v=AbCdEf12345');
 vm.runInContext('releaseMusic()',s.ctx);events.onStateChange({data:1});assert.equal(s.els.youtubeDock.hidden,true);assert(!s.els.youtubeDock.classList.contains('youtube-compact'));
});
test('loss of a cross-origin window handle keeps honest controls without opening duplicates or rerendering the game',()=>{
 const s=sourceSimulation();vm.runInContext('openYoutubeBox()',s.ctx);s.win.closed=true;s.watch();
 assert.equal(s.els.musicMini.hidden,false);assert.equal(s.els.headerMusicToggle.textContent,'MÜZİK KONTROL');assert.equal(s.els.youtubeDock.hidden,true);
 vm.runInContext('openYoutubeBox()',s.ctx);assert.equal(s.calls.length,1);assert.match(s.dialogs[0],/Yeni YouTube penceresi aç/);
});
test('blocked popup presents a usable separate official link and honest PiP guidance',()=>{
 const s=sourceSimulation({blocked:true});vm.runInContext('openYoutubeBox()',s.ctx);
 assert.equal(s.els.musicMini.hidden,true);assert.equal(s.els.youtubeDock.hidden,true);
 assert.match(s.dialogs[0],/target="_blank" rel="noopener noreferrer" href="https:\/\/www\.youtube\.com\/"/);assert.match(s.dialogs[0],/PiP/);
});
test('YouTube video links embed on the table; artist search still goes to the official website',async()=>{
 const s=sourceSimulation();vm.runInContext("showYoutube('AbCdEf12345')",s.ctx);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(s.calls.length,0);assert.equal(s.els.youtubeDock.hidden,false);
 const t=sourceSimulation();vm.runInContext("openYoutubeBox('https://www.youtube.com/results?search_query=turku')",t.ctx);
 assert.equal(t.destinations[0],'https://www.youtube.com/results?search_query=turku');
 const a=sourceSimulation();vm.runInContext("openYoutubeBox('https://www.youtube.com.evil.test/')",a.ctx);assert.equal(a.destinations[0],'https://www.youtube.com/');
 const css=readFileSync('worker/styles.css','utf8');assert.match(css,/min-width:200px;min-height:200px/);assert.match(css,/has-youtube-player #app/);
});
test('header MÜZİKBOX works across game views, and the existing archive remains available from music settings',()=>{
 const html=readFileSync('worker/app.html','utf8');
 assert.match(html,/<header>[\s\S]*?id="turkuboxOpen"[\s\S]*?MÜZİKBOX[\s\S]*?<\/header><aside[\s\S]*?<\/aside><main/);
 assert(src.includes("$('turkuboxOpen').onclick=()=>musicBoxDialog()"));
 assert.match(src,/bind\('openTurkubox',turkuBoxDialog\)/);
 assert.match(src,/turkubox-upload/);
 const reset=src.slice(src.indexOf('async function resetRoom'),src.indexOf('async function resetRoom')+500);
 assert(!reset.includes('releaseMusic()'));
});

test('Küçült and Büyüt beside Durdur resize the current player without any playback restart, close or navigation',async()=>{
 const s=sourceSimulation();
 vm.runInContext("playYoutubeInTable('AbCdEf12345')",s.ctx);
 await new Promise(resolve=>setImmediate(resolve));
 const frame=s.els.youtubePlayer,attempt=s.ctx.musicAttempt,link=frame.src;
 assert.equal(s.els.resizeYoutubeDock.hidden,false);
 assert.match(s.els.resizeYoutubeDock.textContent,/Küçült/);
 s.events().onStateChange({data:1});assert(s.body.classList.contains('youtube-player-compact'));
 vm.runInContext('toggleMusicDockSize()',s.ctx);
 assert(s.els.youtubeDock.classList.contains('youtube-minimized'));assert(s.body.classList.contains('youtube-player-minimized'));assert.match(s.els.resizeYoutubeDock.textContent,/Büyüt/);
 assert.equal(s.els.resizeYoutubeDock['aria-pressed'],'true');
 s.events().onStateChange({data:1});
 assert(s.els.youtubeDock.classList.contains('youtube-minimized'));
 vm.runInContext('toggleMusicDockSize()',s.ctx);
 assert(!s.els.youtubeDock.classList.contains('youtube-minimized'));assert(!s.body.classList.contains('youtube-player-compact'));assert.match(s.els.resizeYoutubeDock.textContent,/Küçült/);
 s.events().onStateChange({data:1});assert(!s.body.classList.contains('youtube-player-compact'));
 assert.equal(s.els.youtubePlayer,frame);assert.equal(frame.src,link);assert.equal(s.ctx.musicAttempt,attempt);assert.equal(s.calls.length,0);assert.equal(s.els.youtubeDock.hidden,false);
 vm.runInContext('releaseMusic()',s.ctx);assert.equal(s.els.resizeYoutubeDock.hidden,true);
 const html=readFileSync('worker/app.html','utf8');assert.match(html,/id="resizeYoutubeDock"[^]*?id="closeYoutubeDock"/);
 const css=readFileSync('worker/styles.css','utf8');assert.match(css,/youtube-player-minimized\{--yt-width:216px;--yt-height:200px\}/);assert.match(css,/\.bottom\{right:var\(--yt-reserve\)\}/);
});
test('unified music box exposes all/song/folk/mixed filters, batch drop, separate effect menu and persistent playback',()=>{
 assert.match(src,/\['all','Tümü'\],\['song','Şarkılar'\],\['folk','Türküler'\],\['mixed','Karışık'\]/);
 assert.match(src,/id="tbFile"[^]*?multiple/);assert.match(src,/tbDrop'\)\.ondrop/);
 assert.match(src,/id="tbSearch"/);assert.match(src,/id="tbShuffle"/);
 assert.match(src,/id="clubPersonalEffects"/);assert.match(src,/id="tablePersonalEffects"/);
 assert.match(src,/customEffectPlay\(kind,t,context\)/);assert.match(src,/personalEndButtons\(\)/);
});

test('personal volume slider immediately adjusts both HTML audio and embedded YouTube, saves and synchronizes all sliders',()=>{
 const code=src.slice(src.indexOf('function applyMusicVolume('),src.indexOf('function setGameBgMode('));
 const audio={volume:1},inputs=[{setAttribute(k,v){this[k]=v}},{setAttribute(k,v){this[k]=v}}],out=[{},{}],notes=[{}],levels=[],saved=[];
 const ctx=vm.createContext({musicMuteLabel:()=> 'Sessiz',gameBgVolume:.16,localStream:null,inlineYoutubePlayer:{setVolume(v){levels.push(v)},unMute(){}},$:id=>id==='musicPlayer'?audio:null,musicSourceOpen:()=>false,musicExternalDetached:false,document:{querySelectorAll:q=>q==='[data-music-volume]'?inputs:q==='[data-music-volume-output]'?out:notes},localStorage:{setItem:(...a)=>saved.push(a)},syncAuctionAudio(){throw Error('Changing music alone must not alter auction audio')}});
 vm.runInContext(code,ctx);
 vm.runInContext('setMusicVolume(37)',ctx);
 assert.equal(audio.volume,.37);assert.equal(levels.at(-1),37);assert.deepEqual(saved.at(-1),['kahve.bgVolume','0.37']);assert.equal(inputs[0].value,'37');assert.equal(inputs[1].value,'37');assert.equal(out[0].textContent,'37%');assert.equal(out[1].textContent,'37%');assert(!inputs[0].disabled);
 vm.runInContext('setMusicVolume(0)',ctx);assert.equal(audio.volume,0);assert.equal(levels.at(-1),0);
 vm.runInContext('setMusicVolume(100)',ctx);assert.equal(audio.volume,1);assert.equal(levels.at(-1),100);
 ctx.localStream={active:true};vm.runInContext('applyMusicVolume()',ctx);assert.equal(audio.volume,.55);assert.equal(levels.at(-1),55);
 ctx.musicExternalDetached=true;vm.runInContext('syncMusicVolumeControls()',ctx);assert(inputs[0].disabled);assert.equal(notes[0].hidden,false);
 assert.match(vm.runInContext("musicVolumeMarkup('volumeTest')",ctx),/type="range" min="0" max="100" step="1"/);
 assert.match(src,/onReady:e=>\{if\(attempt!==musicAttempt\)return;applyMusicVolume\(e.target\)/);
 assert.match(readFileSync('worker/app.html','utf8'),/id="dockVolumeHost"/);
 assert.match(src,/id="tableMusicVolume"/);
});

test('table and self playback use the same room song but local mute and self selection do not issue room commands',()=>{
 const state={id:'table1',tableMusic:{id:'song1',kind:'upload',title:'Shared',by:'Friend',startedAt:Date.now()-10000}};
 const simulate=()=>{
  const calls=[],ctx=vm.createContext({room:structuredClone(state),musicListenMode:'table',tableMusicMuted:false,nativeSharedPaused:false,sharedPlayback:false,sharedMusicKey:'',sharedBlocked:false,tableClockOffset:0,gameBgVolume:.4,lastMusicVolume:.4,musicMessage:'',musicName:'',gameBgMode:'off',DEFAULT_MUSIC_URL:'https://www.youtube.com/',document:{querySelectorAll:()=>[]},$:()=>null,releaseMusic:()=>calls.push('local-stop'),syncMusicVolumeControls(){},turkuBoxDialog(){},req:()=>{calls.push('room-command');throw Error('local action should not request room mutation')},setMusicVolume(){},toast(){},Date});
  const funcs=src.slice(src.indexOf('function tableMusicMode()'),src.indexOf('function turkuBoxDialog()'));
  vm.runInContext(funcs,ctx);
  ctx.startSharedAudio=track=>{calls.push(track.id);ctx.sharedPlayback=true;ctx.sharedMusicKey='table1:'+track.id};
  ctx.syncSharedAudioTime=()=>{};
  return {ctx,calls,run:code=>vm.runInContext(code,ctx)};
 };
 const a=simulate(),b=simulate();
 a.run('syncTableMusic()');b.run('syncTableMusic()');
 assert.deepEqual(a.calls,['song1']);assert.deepEqual(b.calls,['song1']);
 a.run('toggleMusicMute()');assert(a.ctx.tableMusicMuted);assert(!a.ctx.sharedPlayback);assert(b.ctx.sharedPlayback);
 assert.equal(a.ctx.room.tableMusic.id,'song1');assert.equal(b.ctx.room.tableMusic.id,'song1');assert(!a.calls.includes('room-command'));
 a.run('toggleMusicMute()');assert(a.ctx.sharedPlayback);assert.equal(a.calls.at(-1),'song1');
 a.run("chooseMusicMode('self',false)");assert.equal(a.ctx.musicListenMode,'self');assert(!a.ctx.sharedPlayback);
 a.ctx.room.tableMusic={...state.tableMusic,id:'song2'};b.ctx.room.tableMusic={...state.tableMusic,id:'song2'};
 a.run('syncTableMusic()');b.run('syncTableMusic()');
 assert(!a.ctx.sharedPlayback);assert.equal(b.calls.at(-1),'song2');assert(!a.calls.includes('room-command'));
 const elapsed=b.run('elapsedTableTrack(room.tableMusic, 5)');assert(elapsed>=0&&elapsed<5);
});

test('native media card exposes metadata and local play/pause/stop independently of floating controls',async()=>{
 const actions=new Map(),track={id:'song',kind:'upload',title:'Test song'},p={src:'blob:test',paused:false,pause(){this.paused=true},play(){this.paused=false;return Promise.resolve()}},session={setActionHandler(k,v){actions.set(k,v)}};
 const calls=[],ctx=vm.createContext({navigator:{mediaSession:session},MediaMetadata:class{constructor(data){Object.assign(this,data)}},$:id=>id==='musicPlayer'?p:null,musicUrl:p.src,musicName:'Test song',nativeSessionEnabled:false,nativeSessionTitle:'',nativeSharedPaused:false,sharedPlayback:true,sharedMusicKey:'room:song',sharedBlocked:false,tableMusicMuted:false,room:{id:'room',tableMusic:track},tableMusicMode:()=>true,musicSourceOpen:()=>false,musicExternalDetached:false,musicMessage:'',syncMusicUi(){},syncTableMusic(){calls.push('sync-room-player')},syncSharedAudioTime(){calls.push('seek-local')},syncMusicVolumeControls(){},toast(){}});
 vm.runInContext(src.slice(src.indexOf('async function resumeNativeAudio(){'),src.indexOf('function syncMusicUi(){')),ctx);
 vm.runInContext('syncNativeMediaSession()',ctx);
 assert.equal(session.metadata.title,'Test song');assert.equal(session.metadata.album,'Masa müziği');assert.equal(session.playbackState,'playing');
 actions.get('pause')();assert(p.paused);assert(ctx.nativeSharedPaused);assert(!ctx.tableMusicMuted);
 vm.runInContext('syncNativeMediaSession()',ctx);assert.equal(session.playbackState,'paused');
 await actions.get('play')();assert(!p.paused);assert(!ctx.nativeSharedPaused);assert(calls.includes('seek-local'));
 actions.get('stop')();assert(ctx.tableMusicMuted);assert(calls.includes('sync-room-player'));
 assert(readFileSync('worker/app.html','utf8').includes('bubbleDragHandle'));
 assert(!actions.has('volume'));
});

test('floating music bubble is dragged by its handle, remembers position and remains on screen after rotation',()=>{
 const html=readFileSync('worker/app.html','utf8');
 assert.match(html,/<aside id="gameMusicBubble"[^]*?id="bubbleDragHandle"[^]*?id="bubbleMusicVolume" data-music-volume[^]*?data-music-mute/);
 const listeners={},winListeners={},saved=new Map(),classes=new Set();
 const bubble={hidden:false,style:{},getBoundingClientRect(){return {left:parseFloat(this.style.left)||0,top:parseFloat(this.style.top)||0,width:300,height:46}},classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)}};
 const handle={addEventListener:(type,fn)=>listeners[type]=fn,setPointerCapture(id){this.captured=id}};
 const viewport={innerHeight:720,addEventListener:(type,fn)=>winListeners[type]=fn},doc={documentElement:{clientWidth:390}};
 const ctx=vm.createContext({musicBubblePosition:{x:1,y:0},musicBubbleDrag:null,$:id=>id==='gameMusicBubble'?bubble:id==='bubbleDragHandle'?handle:null,window:viewport,document:doc,localStorage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v)},JSON,Math});
 vm.runInContext(src.slice(src.indexOf('function musicBubbleBounds('),src.indexOf('function syncGameMusicBubble(){')),ctx);
 vm.runInContext('bindMusicBubbleDrag();positionMusicBubble()',ctx);
 assert.equal(bubble.style.left,'84px');assert.equal(bubble.style.top,'6px');
 const event=(x,y)=>({button:0,pointerId:7,clientX:x,clientY:y,preventDefault(){},stopPropagation(){}});
 listeners.pointerdown(event(104,16));assert.equal(handle.captured,7);assert(classes.has('music-bubble-dragging'));
 listeners.pointermove(event(35,500));assert.equal(bubble.style.left,'15px');assert.equal(bubble.style.top,'490px');
 // Poll-driven updates cannot move the bubble during a drag.
 vm.runInContext('positionMusicBubble()',ctx);assert.equal(bubble.style.top,'490px');
 listeners.pointerup(event(35,500));assert(!classes.has('music-bubble-dragging'));assert(saved.has('kahve.musicBubblePosition'));
 doc.documentElement.clientWidth=720;viewport.innerHeight=390;winListeners.resize();
 assert(parseFloat(bubble.style.top)>=6&&parseFloat(bubble.style.top)+46<=384);assert(parseFloat(bubble.style.left)+300<=714);
 // Extreme drags are clamped to the usable viewport.
 const rect=bubble.getBoundingClientRect();listeners.pointerdown(event(rect.left+10,rect.top+10));listeners.pointermove(event(9999,9999));listeners.pointerup(event(9999,9999));
 assert.equal(bubble.style.left,'414px');assert.equal(bubble.style.top,'338px');
 const css=readFileSync('worker/styles.css','utf8');assert.match(css,/body\.gaming #gameMusicBubble:not\(\[hidden\]\)\{[^}]*position:fixed/);assert.match(css,/#bubbleDragHandle\{[^}]*touch-action:none/);
});
