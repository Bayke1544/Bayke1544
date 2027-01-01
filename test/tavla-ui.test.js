import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {bgNew,bgAction,bgPublic} from '../worker/tavla.js';
const source=readFileSync('worker/client.js','utf8');
test('Tavla lobby and match always display navigation, 24 points, start and roll controls',()=>{
 const room={type:'tavla',seat:0,owner:'a',me:'a',game:null,scores:[0,0],seats:[{name:'Oyuncu'},null],members:[],reactions:[]};
 const bindings={},actions=[];
 const ctx=vm.createContext({room,esc:String,botPreference:true,compactSeatMarkup:(_,g,i)=>'<b>'+i+'</b>',turnSettings:()=>'',voicePanel:()=>'',reactionChip:()=>'',bind:(id,fn)=>bindings[id]=fn,returnToSalon:()=>actions.push('salon'),busy:false,$:()=>null,toast:()=>{},play:a=>actions.push(a),document:{querySelectorAll:()=>[]}});
 vm.runInContext(source.slice(source.indexOf('let bgSelected=null'),source.indexOf('function tableView()')),ctx);
 const view=()=>vm.runInContext('tavlaView()',ctx);
 let html=view();assert.match(html,/id="start"[^>]*>Tavla oyna/);assert.match(html,/id="tavlaSalon"/);assert.match(html,/tavla-table-layout/);assert.match(html,/data-bg-off/);assert.equal((html.match(/data-bg-point=/g)||[]).length,24);assert.equal((html.match(/tavla-point tavla-bottom/g)||[]).length,12);assert(!/class="tavla-point bottom/.test(html));assert(source.includes("querySelector('nav.bottom')"));
 const g=bgNew();room.game=bgPublic(g,0);
 html=view();assert.match(html,/id="bgRoll"\s*>🎲 Zar at/);assert.match(html,/Zar bekleniyor/);assert.match(html,/id="tavlaSalon"/);
 vm.runInContext('bindTavla()',ctx);bindings.bgRoll();bindings.tavlaSalon();assert.equal(actions[0].kind,'roll');assert.equal(actions[1],'salon');
 bgAction(g,0,{kind:'roll'});room.game=bgPublic(g,0);html=view();assert.match(html,/id="bgRoll" disabled/);assert.equal((html.match(/class="tavla-die die-/g)||[]).length,2);
 room.seat=null;room.game=bgPublic(g,-1);assert.match(view(),/Seyirci olarak izliyorsun/);assert.match(view(),/id="tavlaSalon"/);
});

test('Tavla single tap advances; collecting requires double tap or an explicit trough destination',()=>{
 let now=1000;const actions=[],room={id:'bg',type:'tavla',seat:0,game:{round:1,actions:0,phase:'play',turn:0,step:'move',legal:[{from:7,to:2,die:5},{from:7,to:5,die:2}]}};
 const ctx=vm.createContext({room,busy:false,Date:{now:()=>now},play:a=>actions.push(a),$:()=>null,document:{querySelectorAll:()=>[]}});
 vm.runInContext(source.slice(source.indexOf('let bgSelected=null'),source.indexOf('function tableView()')),ctx);
 vm.runInContext('bgTapPoint(7)',ctx);
 assert.equal(actions.length,1);assert.equal(actions[0].kind,'quick');assert.equal(actions[0].from,7);
 room.game.actions++;room.game.legal=[{from:4,to:24,die:5},{from:4,to:2,die:2}];
 vm.runInContext('bgTapPoint(4)',ctx);assert.equal(actions.length,1);
 now+=300;vm.runInContext('bgTapPoint(4)',ctx);assert.equal(actions.length,2);assert.equal(actions[1].kind,'quick');
 room.game.actions++;vm.runInContext('bgSelected=null;bgTapPoint(4);bgTapPoint(24)',ctx);
 assert.equal(actions.length,3);assert.equal(actions[2].die,5);assert.equal(actions[2].kind,'move');
});

test('Dice settle independently inside board and retain same positions until the next roll',()=>{
 const g={round:1,actions:3,soundEvents:[{seq:2,kind:'roll'}]},css=readFileSync('worker/styles.css','utf8');
 const ctx=vm.createContext({g});vm.runInContext(source.slice(source.indexOf('function tavlaDicePosition'),source.indexOf('function tavlaView')),ctx);
 const pos=()=>JSON.parse(vm.runInContext('JSON.stringify([tavlaDicePosition(g,0),tavlaDicePosition(g,1)])',ctx));
 const p=pos();assert(p[0].x<45&&p[1].x>55);g.actions++;g.soundEvents.push({seq:3,kind:'move'});assert.deepEqual(pos(),p);g.soundEvents.push({seq:4,kind:'roll'});assert.notDeepEqual(pos(),p);
 assert.match(css,/--die-x/);assert.match(css,/3 \* var\(--tavla-pul\)/);
});

test('start offers robots or friend invitations; only complete human tables allow human-only start',()=>{
 const bindings={},calls=[];const room={id:'table',owner:'a',me:'a',seats:[{online:true},null]};
 const ctx=vm.createContext({room,botPreference:true,dialog:html=>calls.push(html),bind:(id,fn)=>bindings[id]=fn,closeDialog:()=>{},tableFriendsDialog:()=>calls.push('friends'),doAction:(act,args)=>calls.push([act,args])});
 vm.runInContext(source.slice(source.indexOf('function startChoiceDialog()'),source.indexOf('async function tableFriendsDialog()')),ctx);
 vm.runInContext('startChoiceDialog()',ctx);assert.match(calls[0],/Robotlarla oyna/);assert.match(calls[0],/Arkadaşını davet et/);assert.doesNotMatch(calls[0],/Arkadaşlarla başla/);
 bindings.startInvite();assert.equal(calls.at(-1),'friends');
 bindings.startRobots();assert.equal(calls.at(-1)[1].autoBots,true);
 room.seats[1]={online:true};vm.runInContext('startChoiceDialog()',ctx);assert.match(calls.at(-1),/Arkadaşlarla başla/);
 bindings.startHumans();assert.equal(calls.at(-1)[1].autoBots,false);
});

test('checker placement has no flight animation while dice retain their independent animation',()=>{
 const scene=readFileSync('worker/scene-motion.js','utf8');
 const branch=scene.slice(scene.indexOf("if(g.type==='tavla'){"),scene.indexOf("}else if(['okey','classic'].includes(g.type))"));
 assert.match(branch,/sceneRollDice/);assert.doesNotMatch(branch,/sceneFly/);
});

test('accepting a table invitation adopts returned seat and session directly, never opens the join form',async()=>{
 const calls=[];const old={id:'old'},joined={token:'new-token',room:{id:'invited',seat:1,serverNow:1}};
 const ctx=vm.createContext({room:old,busy:false,access:{kind:'member'},roomEpoch:0,pollAbort:{abort(){}},token:'old-token',connected:true,tableClockOffset:0,persistedSessionKey:'old',
  req:async act=>{calls.push(act);return act==='social-answer'?{joined}:{}},resetRoom:async()=>{calls.push('resetRoom')},setSaved:()=>calls.push('save'),syncGameMelody:()=>{},syncTableMusic:()=>{},afterJoin:()=>calls.push('afterJoin'),syncVoice:()=>{},toast:()=>{},$:()=>null,switchRoom:()=>{throw Error('Must not open join route')}});
 vm.runInContext(source.slice(source.indexOf('async function answerInvitation('),source.indexOf('let tableInviteAnswering')),ctx);
 assert.equal(await vm.runInContext("answerInvitation({kind:'table',id:'i'},'accepted')",ctx),true);
 assert.deepEqual(calls,['social-answer','leave','resetRoom','save','afterJoin']);assert.equal(ctx.room.id,'invited');assert.equal(ctx.room.seat,1);assert.equal(ctx.token,'new-token');assert.equal(ctx.busy,false);
});
