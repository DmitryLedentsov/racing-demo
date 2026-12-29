import test from 'node:test';
import assert from 'node:assert/strict';
import {renderSize} from '../render-resolution.js';

test('balanced resolution caps both axes and respects the render scale',()=>{
 assert.deepEqual(renderSize(360,800,0,1,'balanced',2.625),[450,1000]);
 assert.deepEqual(renderSize(800,360,0,.8,'balanced',3),[800,360]);
 assert.deepEqual(renderSize(800,360,0,1,'balanced',1),[800,360]);
 assert.deepEqual(renderSize(360,800,0,1,'legacy',3),[360,800]);
 assert.deepEqual(renderSize(360,800,0,1,'native',3),[540,1200]);
});
