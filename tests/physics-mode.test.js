import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePhysicsMode,initialPhysicsMode,physicsPaused} from '../physics-mode.js';
test('single is default and URL overrides are validated',()=>{
 for(const query of ['', '?physics=bad','?physics='])assert.equal(initialPhysicsMode(query),'single');
 assert.equal(initialPhysicsMode('?physics=single'),'single');
 assert.equal(initialPhysicsMode('?physics=worker'),'worker');assert.equal(initialPhysicsMode('?physics=auto'),'auto');
});
test('auto is conservative and unavailable worker falls back',()=>{
 for(const mode of ['single','worker','auto'])assert.equal(resolvePhysicsMode(mode,{cores:8}),'single');
 assert.equal(resolvePhysicsMode('auto',{workerAvailable:true,cores:3}),'single');
 assert.equal(resolvePhysicsMode('auto',{workerAvailable:true,cores:4}),'worker');
 assert.equal(resolvePhysicsMode('worker',{workerAvailable:true,cores:1}),'worker');
 assert.equal(resolvePhysicsMode('single',{workerAvailable:true,cores:8}),'single');
});
test('visibility cannot resume an explicitly paused or transitioning game',()=>{
 for(const hidden of [false,true])for(const paused of [false,true])for(const transition of [false,true])assert.equal(physicsPaused({hidden,paused,transition}),hidden||paused||transition);
});
