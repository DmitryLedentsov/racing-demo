import test from 'node:test';
import assert from 'node:assert/strict';
import {createRaceSimulation} from '../race-simulation.js';
function fixture(){
 const events=[],track={center:()=>0,slope:()=>0,height:()=>0};
 const entries=[0,1].map(id=>{const p={x:0,y:1,z:0};return {id,name:String(id),active:true,vehicle:{current:{p,q:{x:0,z:0}},body:{translation:()=>p,setEnabled:on=>events.push(['enabled',id,on])},reset:pos=>Object.assign(p,{x:pos.x,z:pos.z}),step:(dt,input)=>events.push(['step',id,input.gas]),afterStep:()=>events.push(['after',id])}};});
 const sim=createRaceSimulation({world:{},track,entries,player:entries[0].vehicle,damage:{mode:'off',multiplier:1,step:()=>events.push('damage')},impacts:{scan:()=>events.push('scan'),stats:{}},repair:()=>events.push('repair'),stream:()=>events.push('stream'),onActive:(e,on)=>events.push(['visible',e.id,on])});
 return {sim,entries,events};
}
test('race simulation resets and starts without presentation objects',()=>{
 const {sim,entries,events}=fixture();sim.reset();assert.equal(sim.phase,'ready');assert.deepEqual(sim.state.active,[0,1]);assert.deepEqual(events.slice(0,4),['repair','stream',['enabled',0,true],['visible',0,true]]);
 sim.beforeStep(1/120,{gas:1});assert.equal(sim.phase,'countdown');assert.deepEqual(events.slice(-2),[['step',0,0],['step',1,0]]);sim.eliminatePlayer('TEST');assert.equal(sim.phase,'lost');assert.equal(entries[0].active,false);assert.equal(sim.state.finishOrder[0].reason,'TEST');
});
test('free mode steps only player and preserves collision processing order',()=>{
 const {sim,events}=fixture();sim.setMode('free');assert.deepEqual(sim.state.active,[0]);events.length=0;const input={gas:1};assert.equal(sim.beforeStep(1/120,input),input);sim.afterStep(1/120);assert.deepEqual(events,[['step',0,1],'scan','damage',['after',0]]);
});
