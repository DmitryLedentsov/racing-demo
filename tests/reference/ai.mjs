import {botCommand,zoneAt} from '../../race-core.js';
export function aiTrace(){
 const track={center:()=>0,branch:()=>0,slope:()=>0,period:205};
 const pose={p:{x:0,z:100},velocity:{x:0,z:17},heading:0,yawRate:0,wheelbase:3,lock:.7};
 return ['clear','passing','pressure'].map(name=>{
  const bot={id:1,route:'main',maxSpeed:25,aggression:name==='pressure'?.9:.85,lane:name==='passing'?1.3:0};
  const neighbors=name==='passing'?[{x:1.3,z:107,speed:9,vz:9,vx:0}]:name==='pressure'?[{x:2.6,z:101,speed:17,vx:0,vz:17}]:[];
  return {name,frames:Array.from({length:8},(_,tick)=>({tick,input:botCommand({track,zone:zoneAt({z:120},track),bot,pose,neighbors}),lane:bot.lane,tactic:bot.tactic,targetSpeed:bot.targetSpeed,route:bot.route}))};
 });
}
