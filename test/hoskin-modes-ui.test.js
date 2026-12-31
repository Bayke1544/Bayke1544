import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
const source=readFileSync('worker/client.js','utf8');
test('Hoşkin submenus offer three actual mode selections in both menu surfaces',()=>{
 const ctx=vm.createContext({});vm.runInContext(source.slice(source.indexOf('const hoModes='),source.indexOf('function home()')),ctx);
 const markup=vm.runInContext('hoModeButtons()',ctx);
 assert.match(markup,/data-ho-mode="three">3’lü/);assert.match(markup,/data-ho-mode="solo">Tekli/);assert.match(markup,/data-ho-mode="teams">Eşli/);
 assert(markup.indexOf("Tekli")<markup.indexOf("Eşli")&&markup.indexOf("Eşli")<markup.indexOf("3’lü"));assert.match(source,/id="hoHomeModes"/);assert.match(source,/id="tableHoModes"/);assert.match(source,/returnToSalon\('hoskin',b.dataset.hoMode\)/);
 assert.match(source,/mode:hoMode,target:/);
});
