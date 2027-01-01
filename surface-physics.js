// Gameplay calibration: grip is a multiplier of the existing tire tune.
const profile=(name,grip,rolling,slipScale,angleScale,softness=0,particle='dust')=>Object.freeze({name,grip,rolling,slipScale,angleScale,softness,particle,loose:softness>0||particle==='dust'});
export const surfaces=Object.freeze({
 asphalt:profile('ASPHALT',1,.015,1,1,0,'smoke'),
 concrete:profile('CONCRETE',.95,.012,1,1,0,'smoke'),
 damp:profile('DAMP ASPHALT',.75,.017,.9,.95,0,'water'),
 wet:profile('WET ASPHALT',.55,.020,.85,.9,0,'water'),
 dirt:profile('COUNTRY ROAD',.70,.035,1.7,1.5,.025),
 gravel:profile('GRAVEL',.65,.040,2.1,1.8,.035),
 grass:profile('MEADOW',.50,.045,1.6,1.6,.035),
 wetGrass:profile('WET GRASS',.30,.060,2,2,.06,'mud'),
 mud:profile('MUD',.35,.120,3,2.4,.12,'mud'),
 sand:profile('SAND',.45,.100,2.8,2.3,.10),
 packedSnow:profile('PACKED SNOW',.25,.045,1.7,1.5,.025,'snow'),
 snow:profile('SNOW',.30,.090,2.5,2,.10,'snow'),
 ice:profile('ICE',.08,.008,.55,.65,0,'smoke')
});
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function resolveSurface(base,wetness=0,override='auto',speed=0){
 const w=clamp(wetness,0,1);
 if(override!=='auto'&&surfaces[override])base=surfaces[override];
 const target=base===surfaces.asphalt||base===surfaces.concrete||base===surfaces.damp?surfaces.wet:base===surfaces.dirt||base===surfaces.gravel?surfaces.mud:base===surfaces.grass?surfaces.wetGrass:base;
 const mix=k=>base[k]+(target[k]-base[k])*w;
 const water=base===surfaces.wet?1:base===surfaces.damp?.35+.65*w:target===surfaces.wet?w:0;
 // Approximate progressive hydroplaning, not a fluid simulation.
 const hydro=water*clamp((Math.abs(speed)-19)/16,0,1)*.65;
 return {...base,name:w>.65?target.name:base.name,grip:mix('grip')*(1-hydro),rolling:mix('rolling'),slipScale:mix('slipScale'),angleScale:mix('angleScale'),softness:mix('softness'),particle:w>.35?target.particle:base.particle,hydro};
}
export function createSurfaceWeather(){return {cover:0,wetness:0,target:0,override:'auto',step(dt){const tau=this.target>this.wetness?18:75;this.wetness+=(this.target-this.wetness)*(1-Math.exp(-dt/tau));}};}
// Soft ground adds load-dependent rolling drag, bounded for stability.
export function rollingCoefficient(surface,load,staticLoad){return (surface.rolling??.015)+(surface.softness??0)*.35*clamp(load/Math.max(1,staticLoad),0,2);}

// Signed cover: positive for rain, negative for snow. The terrain shaders use
// this same world-space field, so the two axles cross a puddle in sequence.
export function poolDepth(x,z,rain){
 const basin=Math.sin(.91*x+.38*z)+Math.sin(.61*z-.47*x)+.38*Math.sin(2.07*x-.82*z);
 const t=clamp((basin-1.82+rain*.93)/.22,0,1);
 return t*t*(3-2*t);
}
export function weatherSurface(base,weather,x,z,speed,local=null){
 const {cover,wetness,override}=weather;
 // A physics-only override is an explicit test surface, independent of the
 // map and precipitation. Wet/damp profiles still hydroplane by speed.
 if(override!=='auto'&&surfaces[override])return resolveSurface(surfaces[override],0,'auto',speed);
 if(!cover)return resolveSurface(base,wetness,override,speed);
 if(cover<0){
  const packed=base!==surfaces.grass;
  const snow=local&&Number.isFinite(local.packed)?blendSurfaces(resolveSurface(surfaces.snow,0),resolveSurface(surfaces.packedSnow,0),local.packed):packed?surfaces.packedSnow:surfaces.snow;
  const dry=resolveSurface(base,wetness,override,speed);
  const fraction=local?.snowFraction??Math.sqrt(-cover);
  for(const key of ['grip','rolling','softness','angleScale','slipScale'])dry[key]+=(snow[key]-dry[key])*fraction;
  return !local||fraction>.08?{...dry,name:snow.name,particle:'snow',loose:true}:dry;
 }
 const pool=base===surfaces.grass?0:local?.pool??poolDepth(x,z,cover);
 const damp=resolveSurface(base,Math.max(wetness,cover*.42),override,speed);
 if(pool>0){
  const hydro=pool*clamp((Math.abs(speed)-14)/23,0,1)*.52;
  damp.hydro=Math.max(damp.hydro,hydro);
  damp.grip*=1-.14*pool-hydro;
  damp.rolling+=.016*pool;damp.particle='water';
  if(pool>.5)damp.name='PUDDLE';
 }
 return damp;
}

// Continuous tyre properties across the same blended road/verge the player sees.
// Names/particles follow the dominant material; forces and sinkage do not jump.
export function blendSurfaces(a,b,t){
 if(t<=0)return a;if(t>=1)return b;
 const result={...(t<.5?a:b)};
 for(const k of ['grip','rolling','slipScale','angleScale','softness','hydro'])result[k]=a[k]+(b[k]-a[k])*t;
 result.loose=result.softness>0||result.particle==='dust';
 return result;
}
