import {engineTorque} from './vehicle-specs.js?v=cars2';
// Default five-speed gearbox. Angular velocities are rad/s, torques Nm.
const RAD = Math.PI / 30;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const ratios = [3.50, 2.19, 1.52, 1.13, .86];
const finalDrive = 3.70, reverseRatio = -3.30;
const ratioFor = gear => finalDrive * (gear < 0 ? reverseRatio : ratios[gear - 1]);
export function createTransmission() {
 return {gear:1, omega:900*RAD, shift:0, cooldown:0};
}
export function stepTransmission(state, {dt, throttle, direction, speed, wheelOmega,
 power=7600, launch=1, health=1, disabled=false, spec=null}) {
 const pedal=clamp(Math.abs(throttle),0,1);
 state.shift=Math.max(0,state.shift-dt);
 state.cooldown=Math.max(0,state.cooldown-dt);
 if(disabled){state.omega=0;state.shift=0;return {gear:state.gear,rpm:0,torque:0};}
 const desired=direction<0?-1:direction>0?1:0;
 if(desired && Math.sign(state.gear)!==desired && Math.abs(speed)<1.2 && Math.abs(wheelOmega)<8){
  state.gear=desired;state.shift=.22;state.cooldown=.65;
 }
 if(spec)return driveProfile(state,spec,dt,pedal,!desired||desired===Math.sign(state.gear),wheelOmega,power,launch,health);
 let ratio=ratioFor(state.gear);
 const shaftRPM=Math.max(0,wheelOmega*ratio/RAD);
 if(state.gear>0 && !state.cooldown && !state.shift){
  const up=2700+3000*pedal, down=1250+1800*pedal;
  let next=state.gear;
  if(next<5 && shaftRPM>up)next++;
  else if(next>1 && shaftRPM<down && shaftRPM*ratios[next-2]/ratios[next-1]<up-350)next--;
  if(next!==state.gear){state.gear=next;state.shift=.24;state.cooldown=.65;ratio=ratioFor(next);}
 }
 const rpm=state.omega/RAD;
 const peak=power*.34/(ratios[0]*finalDrive*.90);
 const curve=clamp(1-.48*((rpm-3800)/3800)**2,.45,1);
 const cut=clamp((6500-rpm)/350,0,1);
 const matching=!desired || desired===Math.sign(state.gear);
 const effectivePedal=matching?pedal:0;
 const combustion=peak*curve*effectivePedal*cut*health;
 const drag=12+.018*state.omega;
 const idle=clamp((900-rpm)*.35,0,peak*.5);
 const shaft=wheelOmega*ratio;
 // Slipping clutch at launch, fully released during a shift or at idle.
 const engagement=state.shift||!matching?0:Math.max(clamp((Math.abs(shaft)/RAD-900)/650,0,1),effectivePedal*clamp((rpm-900)/Math.max(300,650-200*launch),0,1));
 const limit=peak*1.6*engagement;
 const clutch=clamp((state.omega-shaft)*3.2,-limit,limit);
 state.omega=clamp(state.omega+(combustion+idle-drag-clutch)*dt/.32,750*RAD,7000*RAD);
 return {gear:state.gear,rpm:state.omega/RAD,torque:clutch===0?0:clutch*ratio*.90};
}

// Automatic driver for a model-specific gearbox. The clutch slips at launch,
// disconnects while shifting and locks to the driven wheels at road speed.
function driveProfile(state,spec,dt,pedal,matching,wheelOmega,power,launch,health){
 const ratio=()=>spec.finalDrive*(state.gear<0?-spec.reverse:spec.gears[state.gear-1]);
 const shaft=()=>Math.max(0,wheelOmega*ratio()/RAD);
 const up=spec.shiftRPM*(.50+.50*pedal);
 if(state.gear>0&&!state.cooldown&&!state.shift){
  let next=state.gear;
  if(next<spec.gears.length&&shaft()>up)next++;
  else if(next>1&&shaft()<up*.56&&shaft()*spec.gears[next-2]/spec.gears[next-1]<up*.90)next--;
  if(next!==state.gear){
   state.gear=next;state.shift=spec.shiftTime;state.cooldown=state.shift+.32;
  }
 }
 const idle=850,slip=idle+(spec.launchRPM-idle)*pedal*launch;
 const demand=Math.max(slip,shaft());
 state.omega+=(Math.min(demand,spec.redline)*RAD-state.omega)*(1-Math.exp(-dt/.066));
 const rpm=state.omega/RAD;
 if(state.shift||!matching)return {gear:state.gear,rpm,torque:0};
 const ignition=clamp((spec.redline-shaft())/240,0,1);
 const torque=engineTorque(spec,rpm)*pedal*health*ignition*power/7600;
 const drag=(1-pedal)*clamp((shaft()-idle)/600,0,1)*(9+.003*rpm);
 return {gear:state.gear,rpm,torque:(torque-drag)*ratio()*spec.efficiency};
}
