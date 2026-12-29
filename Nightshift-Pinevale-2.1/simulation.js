import {captureSnapshot} from './simulation-snapshot.js?v=mt08';
// Fixed-tick simulation orchestration. Still runs synchronously on the main thread.
// Race and track retain their existing responsibilities until later refactoring stages.
export const STEP=1/120;

export class Simulation{
 constructor({world,track,race,clock=()=>performance.now()}){
  this.world=world;
  this.track=track;
  this.race=race;
  this.clock=clock;
  this.tick=0;
  this.time=0;
  world.timestep=STEP;
 }
 snapshot(buffer){return captureSnapshot(this.race,this.tick,buffer);}
 step(input,profile=null,dt=STEP){
  if(!Number.isFinite(dt)||dt<=0||dt>.1)throw new RangeError("Invalid simulation delta");
  this.world.timestep=dt;
  const {world,track,race}=this;
  // Preserve the hidden-HUD fast path: no clock reads or timing allocations.
  if(!profile){
   track.air?.prepare(this.time,race.entries);
   track.weather.step(dt);
   const applied=race.beforeStep(dt,input);
   world.step();
   race.afterStep(dt);
   this.tick++;this.time+=dt;
   return applied;
  }
  const start=this.clock();
  track.air?.prepare(this.time,race.entries);
  track.weather.step(dt);
  const applied=race.beforeStep(dt,input);
  const before=this.clock();
  world.step();
  const solved=this.clock();
  race.afterStep(dt);
  this.tick++;this.time+=dt;
  const end=this.clock();
  profile.add(before-start,solved-before,end-solved);
  return applied;
 }
}
