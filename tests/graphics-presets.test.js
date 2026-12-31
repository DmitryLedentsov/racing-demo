import test from 'node:test';
import assert from 'node:assert/strict';
import {graphicsPreset,isMobileDevice,supportedAA} from '../graphics-presets.js';
import {renderSize} from '../render-resolution.js';
import {PARTICLE_QUALITY} from '../particle-quality.js';
test('exact requested defaults on phone and PC, with support fallbacks',()=>{
 assert.ok(isMobileDevice({userAgent:'Mozilla Android'}));
 assert.ok(isMobileDevice({userAgent:'Macintosh',maxTouchPoints:5}));
 assert.ok(!isMobileDevice({userAgent:'Windows',maxTouchPoints:1}));
 const mobile=graphicsPreset('auto',true),pc=graphicsPreset('auto',false);
 assert.deepEqual([mobile.aaCars,mobile.aaWorld],['fxaa','fxaa']);
 assert.deepEqual([pc.aaCars,pc.aaWorld,pc.anisotropy],['msaa4','msaa4','16']);
 assert.deepEqual(renderSize(800,1200,0,+mobile.resolutionScale,mobile.resolutionMode),[680,1020]);
 assert.deepEqual([mobile.hdrMode,mobile.bloomMode,mobile.vehicleAOScope],['off','off','off']);
 assert.deepEqual(renderSize(1920,1080,0,+pc.resolutionScale,pc.resolutionMode),[1920,1080]);
 assert.equal(supportedAA('msaa4',[{id:'msaa4',disabled:true},{id:'fxaa'}]),'fxaa');
});
test('presets scale rendering and particle cost independently',()=>{
 assert.equal(graphicsPreset('ultralow',true).particleQuality,'low');
 assert.equal(graphicsPreset('ultra',false).particleQuality,'ultra');
 assert.equal(PARTICLE_QUALITY.off.capacity,0);
 assert.ok(PARTICLE_QUALITY.low.capacity<PARTICLE_QUALITY.medium.capacity&&PARTICLE_QUALITY.medium.capacity<PARTICLE_QUALITY.high.capacity);
});
