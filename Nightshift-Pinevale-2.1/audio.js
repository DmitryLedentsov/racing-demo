// Audio graph: six independent engine voices, a common road layer, short
// force-driven contact sounds and a separate, band-limited radio bus.
export const TRACKS=[
 {title:'Всё на свете можешь ты',artist:'Кот Леопольд',file:'leopold.ogg'},
 {title:'Песня поросёнка Фунтика',artist:'Приключения Фунтика',file:'funtik.ogg'},
 {title:'Катание на скейтборде',artist:'Эдуард Артемьев · Курьер',file:'courier.ogg'}
];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const path=name=>new URL('./assets/audio/'+name,import.meta.url).href;
function seeded(seed){return ()=>{seed=Math.imul(seed,1664525)+1013904223|0;return (seed>>>0)/4294967296;};}
function synthBuffer(ctx,seconds,fn){const b=ctx.createBuffer(1,Math.floor(ctx.sampleRate*seconds),ctx.sampleRate),d=b.getChannelData(0),rand=seeded(71);for(let i=0;i<d.length;i++)d[i]=clamp(fn(i/ctx.sampleRate,rand),-1,1);return b;}
function crashBuffer(ctx,metal){let lo=0;return synthBuffer(ctx,.63,(t,r)=>{const n=r()*2-1;lo+=.09*(n-lo);const thud=Math.sin(2*Math.PI*(84*t-31*t*t))*Math.exp(-t*19),body=lo*Math.exp(-t*11),crack=(n-lo)*Math.exp(-t*45),ring=metal?(Math.sin(2*Math.PI*391*t)+.48*Math.sin(2*Math.PI*733*t)+.20*Math.sin(2*Math.PI*1289*t))*Math.exp(-t*16):0;const rattle=(n-lo)*Math.exp(-Math.max(0,t-.075)*28)*(t>.075&&t<.22?.11:0);return Math.min(1,t*900)*(.49*thud+1.1*body+.28*crack+.12*ring+rattle);});}
function enginePulse(ctx){return synthBuffer(ctx,2,(t)=>{const a=t*60*Math.PI*2,b=t*30*Math.PI*2;return .28*Math.sin(a)+.21*Math.sin(a*2+.6)+.13*Math.sin(a*3+1.3)+.08*Math.sin(a*5)+.1*Math.sin(b)+.05*Math.sin(b*3+.4);});}
function textureNoise(ctx){let lo=0;return synthBuffer(ctx,2,(t,r)=>{const n=r()*2-1;lo+=.18*(n-lo);return lo*.65+(n-lo)*.20;});}
export function createGameAudio(ui){
 let ctx=null,master,sfx,music,compressor,mediaNode,engine=null,plate=null,voices=[],road=null,skid=null,crashes=[],enabled=false,loading=null;
 let lastError='',playError='',assetErrors=[];let selected=1,wantsRadio=true,muted=false,sfxVolume=.80,radioVolume=.45,listener={x:0,z:0,rightX:1,rightZ:0},hits=0,activeHits=0,lastHit=-10,updateAt=-1,readyAssets=false,engineLoaded=false,plateLoaded=false;
 const media=new Audio();media.preload='metadata';media.src=path(TRACKS[selected].file);
 function uiUpdate(){const tr=TRACKS[selected];ui.title.textContent=tr.title;ui.artist.textContent=tr.artist;ui.index.textContent=String(selected+1).padStart(2,'0')+' / '+String(TRACKS.length).padStart(2,'0');ui.play.textContent=wantsRadio?'Ⅱ':'▶';ui.play.setAttribute('aria-label',wantsRadio?'Pause radio':'Play radio');ui.mute.textContent=muted?'SOUND OFF':'SOUND ON';ui.mute.setAttribute('aria-pressed',String(muted));ui.status.textContent=enabled?(wantsRadio?'ON AIR':'PAUSED'):'CLICK / DRIVE TO ENABLE';}
 function gain(value,destination){const g=ctx.createGain();g.gain.value=value;g.connect(destination);return g;}
 function filter(type,f,q=0.7){const x=ctx.createBiquadFilter();x.type=type;x.frequency.value=f;x.Q.value=q;return x;}
 function smooth(param,value,t=.065){param.setTargetAtTime(value,ctx.currentTime,t);}
 function setVolumes(){if(!ctx)return;smooth(master.gain,muted?0:.78,.035);smooth(sfx.gain,sfxVolume,.045);smooth(music.gain,radioVolume,.045);}
 function play(){if(!ctx||!wantsRadio)return;media.play().then(()=>{playError='';}).catch(e=>{playError=e.message;ui.status.textContent='TAP PLAY';});}
 async function fetchBuffer(name){const r=await fetch(path(name));if(!r.ok)throw Error('Missing audio '+name);return ctx.decodeAudioData(await r.arrayBuffer());}
 function loopBuffer(buf,target,rate=1){const s=ctx.createBufferSource();s.buffer=buf;s.loop=true;s.playbackRate.value=rate;s.connect(target);s.start();return s;}
 function voice(pulse,noise){const out=gain(0,sfx),pan=ctx.createStereoPanner();pan.connect(out);const lp=filter('lowpass',1700);lp.connect(pan);
  const a=gain(.40,lp),b=gain(.60,lp),r=gain(.035,lp);const ps=loopBuffer(pulse,b),ns=loopBuffer(noise,r);return {out,pan,lp,sampleGain:a,pulseGain:b,noiseGain:r,pulse:ps,noise:ns,sample:null,rpm:900,gear:1,shiftUntil:0};}
 function noiseLayer(buffer,type,f,q){const out=gain(0,sfx),bp=filter(type,f,q);bp.connect(out);const source=loopBuffer(buffer,bp);return {out,bp,source};}
 function setup(){const C=window.AudioContext||window.webkitAudioContext;if(!C)throw Error('Web Audio unavailable');ctx=new C();master=gain(.78,ctx.destination);compressor=ctx.createDynamicsCompressor();compressor.threshold.value=-16;compressor.knee.value=16;compressor.ratio.value=5;compressor.attack.value=.004;compressor.release.value=.14;compressor.connect(master);sfx=gain(sfxVolume,compressor);music=gain(radioVolume,compressor);
  mediaNode=ctx.createMediaElementSource(media);const high=filter('highpass',115),low=filter('lowpass',5700);mediaNode.connect(high);high.connect(low);low.connect(music);
  const pulse=enginePulse(ctx),noise=textureNoise(ctx);voices=Array.from({length:6},()=>voice(pulse,noise));road=noiseLayer(noise,'lowpass',440,.65);skid=noiseLayer(noise,'bandpass',1180,2.4);crashes=[crashBuffer(ctx,false),crashBuffer(ctx,true)];
  // Original CC0 recording blended with a phase-continuous combustion layer.
  // If the sample fails, synthesized voices remain functional.
  loading=Promise.allSettled([fetchBuffer('engine.wav').then(b=>{engine=b;engineLoaded=true;for(const v of voices)v.sample=loopBuffer(b,v.sampleGain,.85);}),fetchBuffer('metal.ogg').then(b=>{plate=b;plateLoaded=true;})]).then(results=>{assetErrors=results.filter(r=>r.status==='rejected').map(r=>String(r.reason));readyAssets=true;});
 }
 async function unlock(){try{if(enabled&&ctx?.state==='running')return true;if(!ctx)setup();const resume=ctx.resume();play();await resume;enabled=ctx.state==='running';setVolumes();uiUpdate();return enabled;}catch(e){lastError=String(e);ui.status.textContent='AUDIO UNAVAILABLE';return false;}}
 function select(n){selected=(n+TRACKS.length)%TRACKS.length;media.src=path(TRACKS[selected].file);media.load();uiUpdate();play();}
 function toggleRadio(){wantsRadio=!wantsRadio;uiUpdate();if(!wantsRadio)media.pause();else if(!enabled)unlock();else play();}
 function toggleMute(){muted=!muted;setVolumes();uiUpdate();}
 function volume(kind,n){if(kind==='radio')radioVolume=clamp(n,0,1);else sfxVolume=clamp(n,0,1);setVolumes();}
 function panAt(p){const dx=p.x-listener.x,dz=p.z-listener.z,d=Math.hypot(dx,dz);return {pan:clamp((dx*listener.rightX+dz*listener.rightZ)/Math.max(5,d),-.93,.93),distance:d};}
 function oneShot(buffer,g,rate,pan){if(!buffer||activeHits>=12)return;const s=ctx.createBufferSource(),a=gain(g,sfx),p=ctx.createStereoPanner();p.pan.value=pan;s.buffer=buffer;s.playbackRate.value=rate;s.connect(p);p.connect(a);activeHits++;s.onended=()=>{activeHits--;s.disconnect();p.disconnect();a.disconnect();};s.start();}
 function impact(e){if(!enabled||!ctx||ctx.state!=='running')return;const {pan,distance}=panAt(e.point),strength=clamp((e.impulse/1280-.30)/3.2,0,1);if(distance>85||strength<.045||ctx.currentTime-lastHit<.028)return;lastHit=ctx.currentTime;hits++;const attenuation=1/(1+(distance/19)**2),g=(.15+.66*strength)*attenuation;oneShot(crashes[e.metal?1:0],g,.84+Math.random()*.30,pan);if(e.metal&&plate)oneShot(plate,g*.44,.65+Math.random()*.28,pan);}
 function update(camera,player,entries){
  if(!enabled||!ctx||ctx.state!=='running')return;
  // Audio parameter updates at 30Hz, not in every 120Hz physics step.
  const now=ctx.currentTime;if(now-updateAt<.031)return;updateAt=now;
  const q=camera.quaternion;listener={x:camera.position.x,z:camera.position.z,rightX:1-2*(q.y*q.y+q.z*q.z),rightZ:2*(q.x*q.z-q.y*q.w)};
  const cars=[{id:0,vehicle:player,active:player.active??player.body.isEnabled()},...entries.filter(e=>e.id!==0)];
  for(let i=0;i<voices.length;i++){const a=voices[i],e=cars.find(e=>e.id===i);if(!e||!e.active){smooth(a.out.gain,0);continue;}const v=e.vehicle,p=v.position??v.body.translation(),{pan,distance}=panAt(p),load=clamp(Math.abs(v.throttle||0),0,1),rpm=clamp(v.rpm||900,800,5500);
   if(a.gear!==v.gear){a.gear=v.gear;a.shiftUntil=now+.10;}const shift=now<a.shiftUntil?.64:1;
   const rpmRatio=clamp(rpm/900,.88,5.6);a.rpm=rpm;
   smooth(a.pulse.playbackRate,rpmRatio,.055);if(a.sample)smooth(a.sample.playbackRate,clamp(.65+rpmRatio*.40,.85,2.75),.055);
   smooth(a.lp.frequency,650+rpm*.34+load*950,.08);smooth(a.sampleGain.gain,(.43+load*.15)*shift);smooth(a.pulseGain.gain,(a.sample?.26:.57)*(1+load*.22)*shift);smooth(a.noiseGain.gain,.025+load*.07);smooth(a.noise.playbackRate,.75+rpm/4500);
   smooth(a.pan.pan,i===0?pan*.16:pan);smooth(a.out.gain,i===0?.37+load*.28:(.31+load*.25)/(1+(distance/12)**2));
  }
  const km=player.speed||0,ground=player.wheels.filter(w=>w.contact),slip=ground.reduce((s,w)=>s+(w.slip||0),0)/Math.max(1,ground.length),bump=ground.reduce((s,w)=>Math.max(s,w.bump||0),0);
  smooth(road.out.gain,ground.length?clamp(km/110,0,.8)*.16+bump*.075:0);smooth(road.bp.frequency,170+km*8);smooth(road.source.playbackRate,.8+km*.011);
  smooth(skid.out.gain,ground.length&&km>9?clamp((slip-.18)*.30,0,.18):0);smooth(skid.bp.frequency,760+km*6);
 }
 media.addEventListener('ended',()=>select(selected+1));media.addEventListener('playing',uiUpdate);media.addEventListener('error',()=>{ui.status.textContent='TRACK UNAVAILABLE';});
 ui.prev.onclick=()=>{ui.prev.blur();select(selected-1);if(!enabled)unlock();};ui.next.onclick=()=>{ui.next.blur();select(selected+1);if(!enabled)unlock();};ui.play.onclick=()=>{ui.play.blur();if(!enabled&&wantsRadio)unlock();else toggleRadio();};ui.mute.onclick=()=>{ui.mute.blur();toggleMute();if(!enabled)unlock();};
 ui.sfx.oninput=e=>volume('sfx',Number(e.target.value));ui.music.oninput=e=>volume('radio',Number(e.target.value));uiUpdate();
 return {unlock,select,next:()=>select(selected+1),prev:()=>select(selected-1),toggleRadio,toggleMute,impact,update,volume,get info(){return {lastError,playError,assetErrors,mediaError:media.error?.message,readyState:media.readyState,networkState:media.networkState,contextTime:ctx?.currentTime,enabled,context:ctx?.state,index:selected,playing:!media.paused,position:media.currentTime,duration:media.duration,readyAssets,engineLoaded,plateLoaded,voices:voices.length,activeHits,hits,muted,radioVolume,sfxVolume};}};
}
