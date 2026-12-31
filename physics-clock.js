import {STEP} from './simulation.js?v=mt19';

// Frame-driven fixed integration. Keep fractional time, cap catch-up and
// measure lost demand. No timers and no speculative input consumption.
export function createPhysicsClock(){
 let debt=0,dropped=0;
 function clear(){debt=dropped=0;}
 function advance(dt,step,overflow=0,maxSteps=6){
  if(!Number.isFinite(dt)||dt<=0||dt>.1)throw Error('Invalid frame delta');
  const total=debt+dt;
  debt=Math.min(.1,total);dropped+=total-debt+overflow;
  let steps=0;
  while(steps<maxSteps&&debt+1e-10>=STEP){
   if(!step())break;
   debt=Math.max(0,debt-STEP);steps++;
  }
  return {steps,debt,dropped};
 }
 // Terrain safety pauses simulated time. Replaying that debt on the first
 // safe tick would advance several frames at once and jerk the presentation.
 function skip(dt,overflow=0){dropped+=debt+dt+overflow;debt=0;return {steps:0,debt,dropped};}
 return {advance,clear,skip};
}
