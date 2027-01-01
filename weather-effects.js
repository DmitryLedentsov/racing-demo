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
 const drops=Array.from({length:192},()=>({}));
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
  mapAge=Infinity;activeDrops=0;drops.forEach(seedDrop);
  ctx.clearRect(0,0,layer.width,layer.height);layer.style.display='none';
  normalCtx.clearRect(0,0,normalLayer.width,normalLayer.height);onRefraction(normalLayer,false);
 }
 let snow=false,strength=0,lens=false,refract=false,density=1,mapAge=Infinity,activeDrops=0;
 function set(mode,amount,_show,ground,camera,refraction=false,lensDensity=1){
  snow=mode==='snow';strength=mode==='off'?0:Math.max(0,Math.min(3,amount));
  const cover=Math.min(1,strength);
  weather.cover=ground?(snow?-cover:cover):0;
  lens=camera;refract=refraction;density=Math.max(0,Math.min(4,Number.isFinite(lensDensity)?lensDensity:1));reset();
 }
 function drawDrop(context,image,p,x,y,rx,ry,alpha){
  context.globalAlpha=alpha;
  context.drawImage(image,p.sx,p.sy,LENS_TILE,LENS_TILE,x-rx,y-ry,rx*2,ry*2);
 }
 function update(dt,kmh,crosswind=0){
  if(!strength||!lens||!density)return;
  const scale=Math.min(1,960/Math.max(stage.clientWidth,stage.clientHeight));
  const w=Math.round(stage.clientWidth*scale),h=Math.round(stage.clientHeight*scale);
  if(!w||!h)return;
  if(layer.width!==w||layer.height!==h){layer.width=w;layer.height=h;}
  const distortion=lens&&refract&&ready(normalAtlas);
  const overlayVisible=lens&&!distortion;
  layer.style.display=overlayVisible?'block':'none';
  if(overlayVisible)ctx.clearRect(0,0,w,h);
  const speed=Math.min(1,Math.max(0,kmh/170));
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
  activeDrops=Math.min(drops.length,Math.ceil(48*density*strength*(snow?.35:1)));
  if(lens)for(let i=0;i<activeDrops;i++){
   const p=drops[i];p.age+=dt*(1+speed*.28);
   if(p.age>p.duration||p.y<-.12||p.y>1.12||p.x<-.12||p.x>1.12){seedDrop(p);p.age=0;}
   const slip=p.sliding?1:0.08;
   p.y+=dt*slip*(.062-speed*.145);
   // Runoff is driven by airflow on the glass, never by screen position.
   p.x+=dt*slip*(p.drift+Math.max(-.04,Math.min(.04,crosswind*.0018)));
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
 reset();return {set,reset,update,get count(){return activeDrops;},get ready(){return ready(overlayAtlas)&&ready(normalAtlas);}};
}
