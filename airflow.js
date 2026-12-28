// Real-time, deterministic wind field in world metres/seconds.
// A compact analytical wake is used instead of a CFD solver or per-car grids.
const TAU=Math.PI*2;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite=(v,f)=>Number.isFinite(v)?v:f;
const wrap=a=>((a%360)+360)%360;
export const AIR_DEFAULTS=Object.freeze({enabled:false,speed:5,direction:90,gust:2,slipstream:true});
export function createAirflow(initial={}){
 const config={...AIR_DEFAULTS},wakes=Array.from({length:6},()=>({})),ambient={x:0,y:0,z:0};
 let count=0,time=0,wx=0,wz=1;
 function configure(next={}){
  config.enabled=!!(next.enabled??config.enabled);
  config.slipstream=!!(next.slipstream??config.slipstream);
  config.speed=clamp(finite(next.speed,config.speed),0,30);
  config.direction=wrap(finite(next.direction,config.direction));
  config.gust=clamp(finite(next.gust,config.gust),0,10);
  const a=config.direction*TAU/360;wx=Math.sin(a);wz=Math.cos(a);
  if(!config.enabled||!config.slipstream)count=0;
 }
 function base(x,y,z,out){
  if(!config.enabled){out.x=out.y=out.z=0;return out;}
  // Smooth, spatially correlated gusts: neighbouring particles see the same
  // wind, rather than receiving unrelated random impulses each frame.
  const g=config.gust;
  const along=config.speed+g*(.58*Math.sin(time*.82+x*.035+z*.019)+.42*Math.sin(time*.31-z*.032));
  const across=g*.36*Math.sin(time*.56+x*.041-z*.026);
  out.x=wx*along+wz*across;
  out.z=wz*along-wx*across;
  out.y=g*.16*Math.sin(time*.95+x*.062+z*.047+y*.11);
  return out;
 }
 function prepare(seconds,entries=[]){
  time=finite(seconds,time);count=0;
  if(!config.enabled||!config.slipstream)return;
  // Capture all vehicles BEFORE any physics impulse: slipstream is independent
  // of race entry iteration order. Presentation uses its own snapshot poses.
  for(const entry of entries){
   if(entry.active===false||count>=wakes.length)continue;
   const v=entry.vehicle??entry;
   const p=v.body?.translation()??v.position??v.current?.p;
   const velocity=v.body?.linvel()??v.velocity;
   if(!p||!velocity)continue;
   base(p.x,p.y,p.z,ambient);
   const vx=velocity.x-ambient.x,vz=velocity.z-ambient.z,speed=Math.hypot(vx,vz);
   if(speed<3)continue;
   const w=wakes[count++];w.owner=v;w.x=p.x;w.y=p.y;w.z=p.z;w.dx=vx/speed;w.dz=vz/speed;w.speed=speed;
   w.length=clamp(7+speed*.85,10,46);
   w.halfLength=(v.spec?.length??5)*.5;
   w.halfWidth=(v.spec?.width??1.9)*.5;
  }
 }
 function sample(x,y,z,out,exclude=null){
  base(x,y,z,out);
  if(!count)return out;
  let best=0,bx=0,by=0,bz=0;
  for(let i=0;i<count;i++){
   const w=wakes[i];if(w.owner===exclude)continue;
   const px=x-w.x,pz=z-w.z;
   const behind=-(px*w.dx+pz*w.dz);
   if(behind<w.halfLength||behind>w.length+w.halfLength)continue;
   const d=behind-w.halfLength,lateral=px*w.dz-pz*w.dx;
   const radius=w.halfWidth+.45+d*.105;
   const height=1.1+d*.065,dy=y-w.y;
   const r2=(lateral/radius)**2+(dy/height)**2;if(r2>=1)continue;
   const envelope=(1-r2)**2*(1-d/w.length)**2*Math.min(1,d/.8);
   // Co-flow in the wake reduces the following car's relative air speed.
   // Pick the strongest wake instead of adding arbitrary drag reductions.
   const induced=w.speed*.32*envelope;if(induced<=best)continue;
   best=induced;
   const swirl=induced*.17*Math.sin(d*.72-time*4.2+lateral*.55);
   bx=w.dx*induced+w.dz*swirl;bz=w.dz*induced-w.dx*swirl;
   by=induced*.10*Math.cos(d*.59-time*3.1+lateral*.4);
  }
  out.x+=bx;out.y+=by;out.z+=bz;return out;
 }
 configure(initial);
 return {configure,prepare,sample,base,get config(){return {...config};},get enabled(){return config.enabled;},get wakeCount(){return count;},get time(){return time;}};
}
// Aerodynamic force (N). CdA is represented by the existing model's calibrated
// road-drag coefficient, so still-air straight-line drag is unchanged. The
// extra lateral coefficient approximates the larger crosswind projected area.
export function airDrag(velocity,wind,right,coefficient,out){
 const x=velocity.x-wind.x,z=velocity.z-wind.z,speed=Math.hypot(x,z);
 const side=x*right.x+z*right.z,k=-Math.max(0,coefficient)*speed;
 out.x=k*(x+side*right.x*.85);out.y=0;out.z=k*(z+side*right.z*.85);return out;
}
