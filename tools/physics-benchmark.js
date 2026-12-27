// Paste into the browser console on a fresh ?review=1 page (both builds).
// Excludes rendering and streaming from timed sections. Streaming cadence matches raceAdvance.
(async()=>{
 const g=window.nightshift;g.review.pause();g.race.setMode('race');g.race.start();
 const dt=1/120, samples=[], timing={beforeMs:0,worldMs:0,afterMs:0}, n=2400,warmup=600;
 for(let i=0;i<warmup+n;i++){
  const command=g.race.reviewPilot(dt),a=performance.now();
  g.track.weather.step(dt);g.race.beforeStep(dt,command);const b=performance.now();
  g.world.step();const c=performance.now();g.race.afterStep(dt);const d=performance.now();
  if(i>=warmup){timing.beforeMs+=b-a;timing.worldMs+=c-b;timing.afterMs+=d-c;}
  if(i%12===0)g.district.updateStreaming(g.race.streamFocus,g.vehicle.body.linvel());
  if((i+1)%120===0)samples.push({step:i+1,state:g.race.state,vehicles:g.race.entries.map(({id,vehicle:v})=>({id,q:v.body.rotation(),velocity:v.body.linvel(),angular:v.body.angvel(),wheels:v.wheels.map(w=>({omega:w.omega,length:w.length,slip:w.slip,load:w.load,detached:!!w.detached}))}))});
 }
 for(const k of Object.keys(timing))timing[k]/=n;
 timing.totalMs=timing.beforeMs+timing.worldMs+timing.afterMs;
 const result={timing,samples};console.log(result);
 const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download='physics-benchmark.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
})();
