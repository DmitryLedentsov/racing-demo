import test from 'node:test';
import assert from 'node:assert/strict';
import {createCrushBounds,crushFace,crushBox} from '../chassis-crush.js';
test('front compression preserves rear and shifts box center',()=>{
 const b=createCrushBounds(.82,.31,1.91);
 assert.ok(crushFace(b,{x:0,y:0,z:1.91},{x:0,y:0,z:-1},.2,.72));
 assert.equal(b.min[2],-1.91);assert.ok(b.max[2]<1.91);
 assert.ok(crushBox(b).center[2]<0);
});
test('repeated side compression is bounded and does not expand other faces',()=>{
 const b=createCrushBounds(.82,.31,1.91);
 for(let i=0;i<100;i++)crushFace(b,{x:b.max[0],y:0,z:0},{x:-1,y:0,z:0},.2,.72);
 assert.ok(Math.abs(b.max[0]-.82*.7)<1e-9);assert.equal(b.min[0],-.82);
 assert.equal(b.max[2],1.91);
});
test('interior contacts do not shrink distant faces',()=>{
 const b=createCrushBounds(.82,.31,1.91);
 assert.equal(crushFace(b,{x:0,y:0,z:0},{x:0,y:0,z:-1},.2,.72),false);
});
