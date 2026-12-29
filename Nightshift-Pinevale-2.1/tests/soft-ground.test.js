import test from 'node:test';
import assert from 'node:assert/strict';
import {createRuts,contactDepth,rutsFor} from '../soft-ground.js';
test('soft ground sinks with load; hard ground never sinks',()=>{
 assert.equal(contactDepth({softness:0},.1,2),0);
 assert.ok(contactDepth({softness:.12},0,1)>.05);
 assert.ok(contactDepth({softness:.12},.04,1)>contactDepth({softness:.12},0,1));
});
test('ruts accumulate locally and remain bounded',()=>{
 const r=createRuts();r.compact(0,0,.12,1,1,.2);const first=r.sample(0,0);assert.ok(first>0);
 for(let i=0;i<100;i++)r.compact(0,0,.12,1,1,1);
 assert.ok(r.sample(0,0)>first);assert.ok(r.sample(0,0)<=.09);assert.equal(r.sample(5,5),0);
});
test('stationary and hard surfaces do not create ruts; memory bounded',()=>{
 const r=createRuts(4);r.compact(0,0,.1,1,0,1);r.compact(0,0,0,1,1,1);assert.equal(r.size,0);
 for(let i=0;i<20;i++)r.compact(i,0,.1,1,1,0);assert.ok(r.size<=4);
});
test('cars share a field only on the same track',()=>{const t={};assert.equal(rutsFor(t),rutsFor(t));assert.notEqual(rutsFor(t),rutsFor({}));});
test('numeric keys distinguish signed coordinates and fallback boundaries',()=>{
 const r=createRuts(8,1);
 const points=[[-33554432,-33554432],[33554431,33554431],[33554432,33554432],[-33554433,-33554433],[0,-1],[-1,0]];
 for(let i=0;i<points.length;i++)r.compact(...points[i],.1,1,i+1,0);
 assert.equal(r.size,points.length);
 for(let i=0;i<points.length;i++)assert.equal(r.sample(...points[i]),.1*.75*(1-Math.exp(-(i+1)*1.8)));
 r.clear();assert.equal(r.size,0);
});
