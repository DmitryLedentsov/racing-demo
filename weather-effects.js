import {LENS_TILE,lensTileOrigin} from './particle-vfx-layout.js';
// Fixed pools, a capped overlay, and an optional capped water-normal map.
// No synchronous framebuffer readback, runtime texture painting, or extra pass.
export function createWeatherEffects(stage,weather,onRefraction=()=>{},{random=Math.random}={}){
 const layer=document.createElement('canvas'),ctx=layer.getContext('2d');
 layer.setAttribute('aria-hidden','true');
 layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;image-rendering:auto;display:none';
 stage.append(layer);
 const normalLayer=document.createElement('canvas'),normalCtx=normalLayer.getContext('2d');
 const overlayAtlas=new Image(),normalAtlas=new Image();
 overlayAtlas.src=new URL('./assets/vfx/lens-overlay.png?v=rain2',import.meta.url).href;
 normalAtlas.src=new URL('./assets/vfx/lens-normal.png?v=rain2',import.meta.url).href;
 const ready=img=>img.complete&&img.naturalWidth>0;
 const particles=Array.from({length:480},()=>({})),drops=Array.from({length:48},()=>({}));
 function seed(p){
  p.x=random();p.y=random();p.size=.25+random()*.75;p.age=random()*3;
 }
 function seedDrop(p){
  seed(p);
  // Most beads pin to the lens; a few coalesce into larger, moving drops.
  const kind=random();
  p.sprite=kind<.72?Math.floor(random()*4):kind<.92?4+Math.floor(random()*2):6+Math.floor(random()*2);
  [p.sx,p.sy]=lensTileOrigin(p.sprite);
  p.radius=p.sprite<4?.005+random()*.006:p.sprite<6?.011+random()*.006:.015+random()*.007;
  p.duration=p.sprite<4?3.5+random()*5:1.9+random()*3;
  p.age=random()*p.duration;p.stretch=.92+random()*.18;
  p.drift=(random()-.5)*.009;
  p.sliding=p.sprite>=6;
 }
 function reset(){
  clock=0;mapAge=Infinity;particles.forEach(seed);drops.forEach(seedDrop);
  ctx.clearRect(0,0,layer.width,layer.height);layer.style.display='none';
  normalCtx.clearRect(0,0,normalLayer.width,normalLayer.height);onRefraction(normalLayer,false);
 }
 let snow=false,strength=0,falling=false,lens=false,refract=false,clock=0,mapAge=Infinity;
 function set(mode,amount,show,ground,camera,refraction=false){
  snow=mode==='snow';strength=mode==='off'?0:amount;
  weather.cover=ground?(snow?-strength:strength):0;
  falling=show;lens=camera;refract=refraction;reset();
 }
 function drawDrop(context,image,p,x,y,rx,ry,alpha){
  context.globalAlpha=alpha;
  context.drawImage(image,p.sx,p.sy,LENS_TILE,LENS_TILE,x-rx,y-ry,rx*2,ry*2);
 }
 function update(dt,kmh){
  if(!strength||(!falling&&!lens))return;
  const scale=Math.min(1,960/Math.max(stage.clientWidth,stage.clientHeight));
  const w=Math.round(stage.clientWidth*scale),h=Math.round(stage.clientHeight*scale);
  if(!w||!h)return;
  if(layer.width!==w||layer.height!==h){layer.width=w;layer.height=h;}
  const distortion=lens&&refract&&ready(normalAtlas);
  const overlayVisible=falling||lens&&!distortion;
  layer.style.display=overlayVisible?'block':'none';
  if(overlayVisible)ctx.clearRect(0,0,w,h);clock+=dt;
  const speed=Math.min(1,Math.max(0,kmh/170));
  if(falling){
   ctx.strokeStyle=snow?'#e6f4ffce':'#c3dff888';ctx.lineCap='round';
   for(let i=0;i<particles.length*strength;i++){
    const p=particles[i],k=p.size;
    const dx=(p.x-.5)*speed*.85+(snow?.072*Math.sin(clock*1.6+i):-.12);
    const dy=(snow?.24:1.55)+(p.y-.43)*speed*.8;
    p.x=(1+p.x+dx*dt*k)%1;p.y=(1+p.y+dy*dt*k)%1;
    const x=p.x*w,y=p.y*h,len=snow?.003:.023;
    ctx.globalAlpha=k;ctx.lineWidth=(snow?3.5:1.2)*k;
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+dx*w*len*k,y+dy*h*len*k);ctx.stroke();
   }
  }
  let nw=0,nh=0,redraw=false;
  if(distortion){
   nw=w;nh=h;
   // Slow lens motion needs at most 30 uploads/sec, independently of RAF.
   mapAge+=dt;
   if(normalLayer.width!==nw||normalLayer.height!==nh){normalLayer.width=nw;normalLayer.height=nh;mapAge=Infinity;}
   redraw=mapAge>=1/30;
   if(redraw){normalCtx.clearRect(0,0,nw,nh);mapAge=Number.isFinite(mapAge)?mapAge%(1/30):0;}
  }
  // Snow occasionally melts on the lens, rather than producing a rainstorm.
  if(lens)for(let i=0;i<drops.length*strength*(snow?.35:1);i++){
   const p=drops[i];p.age+=dt*(1+speed*.28);
   if(p.age>p.duration||p.y<-.12||p.y>1.12||p.x<-.12||p.x>1.12){seedDrop(p);p.age=0;}
   const slip=p.sliding?1:0.08;
   p.y+=dt*slip*(.062-speed*.145);
   p.x+=dt*slip*(p.drift+(p.x-.5)*speed*.12);
   const r=p.radius*Math.min(w,h),ry=r*p.stretch*(1+(p.sliding?.55:.15)*speed);
   const fade=Math.max(0,Math.min(1,p.age*7,(p.duration-p.age)*3));
   // In HQ the water's colour comes exclusively from the live HDR scene.
   // The fallback texture is used only when refraction is off/unavailable.
   if(distortion){if(redraw)drawDrop(normalCtx,normalAtlas,p,p.x*nw,p.y*nh,r,ry,fade);}
   else if(ready(overlayAtlas))drawDrop(ctx,overlayAtlas,p,p.x*w,p.y*h,r,ry,fade);
  }
  ctx.globalAlpha=1;
  if(distortion)normalCtx.globalAlpha=1;
  if(redraw||!distortion)onRefraction(normalLayer,distortion);
 }
 reset();return {set,reset,update,get ready(){return ready(overlayAtlas)&&ready(normalAtlas);}};
}
