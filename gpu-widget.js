// Small, event-driven HUD surfaces. The scene owns the only WebGL/WebGPU context.
export function createHUDWidget(root,paint){
 const W=Number(root.dataset.width),H=Number(root.dataset.height);
 let canvas,ctx,data,frame=0,updates=0,width=0,height=0;
 function render(){
  frame=0;
  if(!data||!width||!height)return;
  if(!canvas){
   canvas=document.createElement('canvas');
   canvas.className='hud-widget';canvas.setAttribute('aria-hidden','true');
   ctx=canvas.getContext('2d');root.replaceChildren(canvas);
  }
  const dpr=Math.min(2,window.devicePixelRatio||1);
  const w=Math.max(1,Math.round(width*dpr)),h=Math.max(1,Math.round(height*dpr));
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  ctx.setTransform(w/W,0,0,h/H,0,0);
  ctx.clearRect(0,0,W,H);
  paint(ctx,W,H,data);
  updates++;
 }
 function schedule(){if(data&&width&&height&&!frame)frame=requestAnimationFrame(render);}
 const observer=new ResizeObserver(([entry])=>{
  width=entry.contentRect.width;height=entry.contentRect.height;schedule();
 });
 observer.observe(root);
 window.addEventListener('resize',schedule);
 return {
  update(next){data=next;schedule();},
  get updates(){return updates;},get api(){return ctx?'canvas':null;},
  get pixels(){return canvas?canvas.width*canvas.height:0;},reset(){updates=0;},
  dispose(){observer.disconnect();window.removeEventListener('resize',schedule);cancelAnimationFrame(frame);canvas?.remove();}
 };
}
