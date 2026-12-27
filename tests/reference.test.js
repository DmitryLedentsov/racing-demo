import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {aiTrace} from './reference/ai.mjs';
import {compare} from './reference/compare.mjs';
const baseline=name=>new URL(`./reference/${name}.json`,import.meta.url);
test('AI reference: clear road, passing and pressure',()=>compare(aiTrace(),JSON.parse(readFileSync(baseline('ai'),'utf8'))));
test('physics reference: fixed tick replay',async()=>{
 const {physicsTrace}=await import('./reference/physics.mjs');
 const actual=await physicsTrace();
 compare(await physicsTrace(),actual);
 assert.ok(actual.find(s=>s.name==='collision').frames.at(-1).hits.hits>0,'collision must occur');
 assert.ok(actual.find(s=>s.name==='damage').frames.some(f=>f.cars[0].wheels.some(w=>w.wear>0)),'damage must occur');
 assert.ok(existsSync(baseline('physics')),'Missing frozen physics reference: run npm run reference:capture on the original single-thread implementation');
 compare(actual,JSON.parse(readFileSync(baseline('physics'),'utf8')));
});
test('reference comparison rejects changed values and missing fields',()=>{
 compare({x:1.000001,flag:true},{x:1,flag:true});
 assert.throws(()=>compare({x:1.1},{x:1}));
 assert.throws(()=>compare({x:NaN},{x:1}));
 assert.throws(()=>compare({},{x:1}));
});
