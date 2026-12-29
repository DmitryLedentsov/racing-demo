// Bounded, opt-in measurement windows; all times are milliseconds.
export class WorkerDiagnostics {
 constructor(){this.reset();}
 reset(){this.last=null;this.latest=null;this.clear();}
 clear(){this.intervals=[];this.ages=[];this.frameAges=[];this.camera=[];this.frames=0;this.clamped=0;this.repeated=0;this.skipped=0;this.ticks=0;this.elapsed=0;this.lastFrameTick=null;this.poolMisses=0;this.pumpMax=0;}
 snapshot(tick,received,sent,meta={}){
  const old=this.last;this.last={tick,received,meta};
  if(old&&tick>=old.tick){const delta=tick-old.tick;if(this.intervals.length<4096)this.intervals.push(received-old.received);this.elapsed+=received-old.received;this.ticks+=delta;this.skipped+=Math.max(0,delta-(meta.timing?.steps??1));this.poolMisses+=Math.max(0,(meta.poolMisses??0)-(old.meta.poolMisses??0));}
  if(this.ages.length<4096&&Number.isFinite(sent))this.ages.push(Math.max(0,received-sent));
  this.pumpMax=Math.max(this.pumpMax,meta.pumpMax??0);
 }
 frame(tick,alpha,age){if(Number.isFinite(age))this.frameAges.push(Math.max(0,age));this.frames++;if(alpha>=1)this.clamped++;if(tick===this.lastFrameTick)this.repeated++;this.lastFrameTick=tick;}
 cameraReply(ms){if(Number.isFinite(ms)&&ms>=0)this.camera.push(ms);}
 report(){const stats=a=>{if(!a.length)return null;const sorted=a.slice().sort((x,y)=>x-y);return {mean:a.reduce((x,y)=>x+y,0)/a.length,p99:sorted[Math.ceil(a.length*.99)-1],max:sorted.at(-1)};};return {intervalMs:stats(this.intervals),deliveryMs:stats(this.ages),cameraMs:stats(this.camera),frameAgeMs:stats(this.frameAges),hz:this.elapsed>0?1000*this.ticks/this.elapsed:null,skipped:this.skipped,poolMisses:this.poolMisses,pumpMax:this.pumpMax,frames:this.frames,clamped:this.clamped,repeated:this.repeated};}
 drain(){const r=this.report();const tick=this.lastFrameTick;this.clear();this.lastFrameTick=tick;this.latest=r;return r;}
}
