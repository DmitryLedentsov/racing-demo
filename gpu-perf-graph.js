import {createHUDWidget} from './gpu-widget.js';

export function createGPUPerfGraph(root){
 return createHUDWidget(root,(ctx,w,h,history)=>{
  ctx.fillStyle='#ffdec445';
  for(const y of [h/3,2*h/3])ctx.fillRect(0,Math.round(y),w,1);
  const n=Math.min(history.count,120,Math.floor(w/2)),samples=history.samples;
  for(let i=0;i<n;i++){
   const ms=samples[(history.next-1-i+samples.length)%samples.length];
   const bar=Math.min(h,Math.max(1,Math.round(ms*h/50)));
   ctx.fillStyle=ms>34?'#ff785f':ms>17?'#ffc078':'#8bd6c0';
   ctx.fillRect(w-2*(i+1),h-bar,2,bar);
  }
 });
}
