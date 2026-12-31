import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';import {hoAnalysis} from '../worker/hoskin.js';
const js=readFileSync('worker/client.js','utf8'),css=readFileSync('worker/styles.css','utf8');
const code=js.slice(js.indexOf('const hoSuitNames='),js.indexOf('function hoSettings('));
test('Calculation table uses valid groups only, recommended trump, alternate totals and ready action',()=>{
 const analysis=hoAnalysis([0,1,2,3,4,20,21,22,23,24,10,30,9,14,19]);
 const ctx=vm.createContext({analysis,esc:String});vm.runInContext(code,ctx);
 const html=vm.runInContext('hoCalculationMarkup(analysis,0)',ctx);
 assert.match(html,/KOZ MAÇA/);assert.match(html,/300 P/);assert.match(html,/id="hoCalcReady"/);assert.match(html,/data-ho-calc-trump="3"/);
 assert.match(html,/Aslar/);assert.doesNotMatch(html,/Papazlar/);
 assert.notEqual(html,vm.runInContext('hoCalculationMarkup(analysis,1)',ctx));
 assert.match(css,/@media \(orientation:portrait\)[\s\S]*?\.ho-calc-grid/);
 assert.match(css,/@media \(orientation:landscape\)[\s\S]*?\.ho-calc-grid/);
});
