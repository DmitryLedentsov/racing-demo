// Fixed pools and one capped canvas. No full-resolution postprocess pass.
export function createWeatherEffects(stage,weather){
 const layer=document.createElement('canvas'),ctx=layer.getContext('2d');
 layer.setAttribute('aria-hidden','true');
 layer.style.cssText='position:absolute;inset:0;pointer-events:none;image-rendering:auto;display:none';
 stage.append(layer);
 const particles=Array.from({length:360},()=>({})),drops=Array.from({length:36},()=>({}));
 const random=Math.random;
 function seed(p){
  p.x=random();p.y=random();p.size=.25+random()*.75;p.age=random()*3;
 }
 function reset(){
  particles.forEach(seed);drops.forEach(seed);
  ctx.clearRect(0,0,layer.width,layer.height);layer.style.display='none';
 }
 let snow=false,strength=0,falling=false,lens=false,clock=0;
 function set(mode,amount,show,ground,camera){
  snow=mode==='snow';strength=mode==='off'?0:amount;
  weather.cover=ground?(snow?-strength:strength):0;
  falling=show;lens=camera;reset();
 }
 // Reuse a single shaded bead sprite including a dark rim and sky glint.
 const sprite=document.createElement('canvas');sprite.width=sprite.height=64;
 const g=sprite.getContext('2d'),rim=g.createRadialGradient(32,32,1,32,32,31);
 rim.addColorStop(0,'#a8c9dd08');rim.addColorStop(.72,'#b3d3f330');
 rim.addColorStop(.87,'#20334680');rim.addColorStop(1,'#d7efff00');
 g.fillStyle=rim;g.fillRect(0,0,64,64);g.strokeStyle='#e7f7ffbc';g.lineWidth=4;
 g.beginPath();g.arc(32,32,22,3.8,4.9);g.stroke();
 function update(dt,kmh){
  if(!strength||(!falling&&!lens))return;
  const scale=Math.min(1,960/Math.max(stage.clientWidth,stage.clientHeight));
  const w=Math.round(stage.clientWidth*scale),h=Math.round(stage.clientHeight*scale);
  if(!w||!h)return;
  if(layer.width!==w||layer.height!==h){layer.width=w;layer.height=h;}
  layer.style.display='block';ctx.clearRect(0,0,w,h);clock+=dt;
  const speed=Math.min(1,kmh/170);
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
  if(lens)for(let i=0;i<drops.length*strength;i++){
   const p=drops[i];p.age+=dt*(.7+speed*.5);
   if(p.age>3){seed(p);p.age=0;}
   p.y+=dt*p.size*p.size*(.055-speed*.10);
   const r=(.009+.023*p.size)*Math.min(w,h);
   ctx.globalAlpha=Math.min(1,p.age*4,3-p.age)*.77;
   ctx.drawImage(sprite,p.x*w-r,p.y*h-r,r*2,r*2.35);
  }
  ctx.globalAlpha=1;
 }
 reset();return {set,reset,update};
}
