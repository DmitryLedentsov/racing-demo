import test from 'node:test';
import assert from 'node:assert/strict';
import {surfaces,resolveSurface,createSurfaceWeather,rollingCoefficient} from '../surface-physics.js';
import {tireForces} from '../tire-models.js';
test('dry profiles and override',()=>{assert.equal(resolveSurface(surfaces.dirt).grip,.7);assert.equal(resolveSurface(surfaces.dirt,0,'ice').grip,.08);});
test('rain and drying are gradual',()=>{const w=createSurfaceWeather();w.target=1;w.step(18);assert.ok(w.wetness>.6&&w.wetness<.7);w.target=0;w.step(75);assert.ok(w.wetness>.2&&w.wetness<.3);});
test('wet road loses grip at speed',()=>{assert.ok(resolveSurface(surfaces.asphalt,1,'auto',40).grip<resolveSurface(surfaces.asphalt,1).grip);assert.equal(resolveSurface(surfaces.asphalt,0,'auto',40).grip,1);});
test('soft terrain increases drag',()=>{assert.ok(rollingCoefficient(surfaces.mud,4000,3000)>rollingCoefficient(surfaces.asphalt,4000,3000));});
for(const model of ['brush','pacejka'])test(`${model} surface compliance and friction limit`,()=>{const a=tireForces(model,.08,.03,3000,true,surfaces.asphalt),b=tireForces(model,.08,.03,3000,true,surfaces.gravel);assert.ok(Math.hypot(b.fx,b.fy)<Math.hypot(a.fx,a.fy));for(const s of Object.values(surfaces)){const f=tireForces(model,2,.8,3000,true,s);assert.ok(Math.hypot(f.fx,f.fy)<=3000+1e-8);}});
