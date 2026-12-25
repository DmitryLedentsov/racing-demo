// Use raw animation timestamps. The physics timestep is capped during slow frames.
export class FrameTimes{
 constructor(capacity=240){
  this.samples=new Float64Array(capacity);
  this.reset();
 }
 reset(){
  this.last=null;this.count=0;this.next=0;this.elapsed=0;this.frames=0;
 }
 push(now){
  const previous=this.last;
  this.last=now;
  if(previous===null||now<=previous)return null;
  const ms=now-previous;
  this.samples[this.next]=ms;
  this.next=(this.next+1)%this.samples.length;
  this.count=Math.min(this.count+1,this.samples.length);
  this.elapsed+=ms;this.frames++;
  if(this.elapsed<500)return null;
  const mean=this.elapsed/this.frames;
  this.elapsed=0;this.frames=0;
  const sorted=this.samples.slice(0,this.count).sort();
  return {fps:1000/mean,mean,p99:sorted[Math.ceil(.99*this.count)-1]};
 }
}

function plot(canvas,history){
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
 const n=Math.min(history.count,120),samples=history.samples;
 ctx.clearRect(0,0,w,h);
 // Fixed scale from 0 to 50 ms, with guides for 60 and 30 FPS.
 ctx.fillStyle='#ffdec445';
 for(const y of [h/3,2*h/3])ctx.fillRect(0,Math.round(y),w,1);
 for(let i=0;i<n;i++){
  const ms=samples[(history.next-1-i+samples.length)%samples.length];
  const height=Math.min(h,Math.max(1,Math.round(ms*h/50)));
  ctx.fillStyle=ms>34?'#ff785f':ms>17?'#ffc078':'#8bd6c0';
  ctx.fillRect(w-2*(i+1),h-height,2,height);
 }
}

export function createPerformanceHUD(renderer,panel,toggle){
 const times=new FrameTimes(),find=id=>panel.querySelector('#'+id);
 function reset(){
  times.reset();
  find('perfFPS').textContent='—';
  find('perfTiming').textContent='Measuring…';
  find('perfDraw').textContent='';
  plot(find('perfGraph'),times);
 }
 function show(on){
  panel.hidden=!on;toggle.checked=on;
  if(on)reset();
 }
 toggle.onchange=()=>{show(toggle.checked);toggle.blur();};
 window.addEventListener('keydown',e=>{
  if(e.code!=='F3'||e.ctrlKey||e.altKey||e.metaKey)return;
  e.preventDefault();
  if(!e.repeat)show(panel.hidden);
 });
 document.addEventListener('visibilitychange',()=>{if(!panel.hidden)reset();});
 show(false);
 return {
  get visible(){return !panel.hidden;},
  render(now,draw,dt){
   if(panel.hidden){draw(dt);return;}
   // Count the entire frame, including shadow, AA, optics and bloom passes.
   const info=renderer.info,autoReset=info.autoReset;
   info.autoReset=false;info.reset();
   try{draw(dt);}finally{info.autoReset=autoReset;}
   const stats=times.push(now);
   if(!stats)return;
   const {fps,mean,p99}=stats;
   find('perfFPS').textContent=fps.toFixed(1);
   find('perfTiming').textContent=mean.toFixed(1)+' ms  ·  P99 '+p99.toFixed(1)+' ms';
   find('perfDraw').textContent=info.render.calls+' draws  ·  '+(info.render.triangles/1000).toFixed(1)+'k tris';
   plot(find('perfGraph'),times);
  }
 };
}
