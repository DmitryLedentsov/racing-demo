import {createHUDWidget} from './gpu-widget.js';

const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
export function createGPUMinimap(root){
 let previous=null;
 const colors=new Map();
 const widget=createHUDWidget(root,(ctx,W,H,{zone,track,entries})=>{
  const scale=(H-22)/(zone.length+38),centerZ=zone.z-zone.length*.34;
  const px=x=>W/2+(x-zone.x)*scale,py=z=>H/2-(z-centerZ)*scale;
  const rear=py(zone.rear);
  ctx.fillStyle='#171418dc';ctx.fillRect(0,0,W,H);
  ctx.fillStyle='#e65d3b35';ctx.fillRect(0,rear,W,Math.max(0,H-rear));
  ctx.lineWidth=2.8;ctx.strokeStyle='#cbaa7b70';
  for(const fn of track.fixed?[track.center]:[track.center,track.branch]){
   ctx.beginPath();
   for(let i=0;i<=64;i++){
    const z=zone.rear-15+i*(zone.length+55)/64;
    ctx.lineTo(px(fn(z)),py(z));
   }
   ctx.stroke();
  }
  if(track.fixed){ctx.fillStyle='#ffce94';ctx.fillRect(px(track.center(track.finishZ))-9,py(track.finishZ)-2,18,4);}
  ctx.fillStyle='#ef965c';ctx.fillRect(0,rear-1,W,2);
  ctx.fillStyle='#e6d3ad60';
  for(let x=0;x<W;x+=8)ctx.fillRect(x,py(zone.z)-1,3,2);
  for(const e of entries){
   const x=clamp(px(e.x),5,W-5),y=clamp(py(e.z),5,H-5);
   if(!colors.has(e.color))colors.set(e.color,'#'+e.color.toString(16).padStart(6,'0'));
   ctx.beginPath();ctx.arc(x,y,e.id===0?4:3,0,Math.PI*2);
   ctx.fillStyle=colors.get(e.color);ctx.fill();
   if(e.id===0||e.id===zone.leaderId){
    ctx.lineWidth=1.5;ctx.strokeStyle=e.id===0?'#252025':'#ef965c';ctx.stroke();
   }
  }
 });
 const update=widget.update;
 widget.update=data=>{
  const {zone,track,entries}=data,old=previous;
  // Ignore motion smaller than a tenth of a logical map pixel. Keep the
  // previous submitted positions so subpixel movement can accumulate.
  const epsilon=(zone.length+38)/(Number(root.dataset.height)-22)*.1;
  const near=(a,b)=>Math.abs(a-b)<epsilon;
  if(old&&old.track===track&&old.zone.length===zone.length&&old.zone.leaderId===zone.leaderId&&near(old.zone.x,zone.x)&&near(old.zone.z,zone.z)&&near(old.zone.rear,zone.rear)&&old.entries.length===entries.length&&entries.every((entry,i)=>{
   const before=old.entries[i];return entry.id===before.id&&entry.color===before.color&&near(entry.x,before.x)&&near(entry.z,before.z);
  }))return;
  previous=data;update(data);
 };
 return widget;
}
