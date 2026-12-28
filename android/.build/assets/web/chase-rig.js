// Independent chase orbit with wrapped, acceleration-limited heading.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
export class ChaseRig{
 constructor(){this.yaw=0;this.rate=0;this.ready=false;}
 reset(){this.ready=false;this.rate=0;}
 step(dt,body,course,speed,forward){
  const offset=forward?clamp(wrap(course-body),-.9,.9)*smooth(1.5,8,speed)*.64:0;
  const target=body+offset;
  if(!this.ready){this.yaw=target;this.rate=0;this.ready=true;return this.yaw;}
  // Critically damped orbit, with bounded angular velocity and acceleration.
  // Substep for deterministic behaviour even when the frame time is irregular.
  const n=Math.max(1,Math.ceil(dt/.012)),h=dt/n;
  for(let i=0;i<n;i++){const error=wrap(target-this.yaw),accel=clamp(error*7.5-this.rate*5.5,-3.6,3.6);
   this.rate=clamp(this.rate+accel*h,-1.22,1.22);this.yaw=wrap(this.yaw+this.rate*h);}
  return this.yaw;
 }
}
