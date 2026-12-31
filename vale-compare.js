import {gpuTimer} from './performance-hud.js?v=wg1';
import {readVale} from './vale-stage.js?v=repair4';
import {ULTRA_LIGHT} from './vale-ultra-light.js';

// Fixed-tick playback decouples the driven line from display frame rate.
// Each pass loads a fresh page so resources from High never affect Dynamic.
const baseModes=['dynamic','standard','high'],labels={dynamic:'Dynamic',standard:'Baked · Standard',high:'Baked · High',ultra:'Baked · Ultra'};
const key='pinevale-comparison-v2';
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const byId=id=>document.getElementById(id);
function launch(mode,replace,renderer){
 const url=new URL(location.href);
 for(const [k,v] of Object.entries({map:'vale',lighting:mode,renderer,review:1,compare:1}))url.searchParams.set(k,v);
 if(replace)location.replace(url);else location.assign(url);
}
export async function beginComparison(){
 try{
  const game=window.nightshift,r=game.renderer,renderer=r.isWebGPURenderer?'webgpu':'webgl',modes=[...baseModes];
  const max=r.isWebGPURenderer?r.backend.device.limits.maxTextureDimension2D:r.capabilities.maxTextureSize;
  if(max>=ULTRA_LIGHT.width)try{
   const prefix=game.track.treeStyle==='ponderosa'?'pines/':'',manifest=await readVale(prefix+'ultra/manifest.json');
   if(Object.entries(ULTRA_LIGHT).every(([k,v])=>manifest[k]===v)&&manifest.treeStyle===game.track.treeStyle)modes.push('ultra');
  }catch{}
  sessionStorage.setItem(key,JSON.stringify({results:[],returnTo:location.search,renderer,modes}));
  launch(modes[0],false,renderer);
 }catch{byId('stageInfo').textContent='Enable tab storage to run the comparison, or use F3 in each mode.';}
}
export function timingStats(times){
 const sorted=[...times].sort((a,b)=>a-b);
 const mean=times.reduce((a,b)=>a+b,0)/times.length;
 return {fps:1000/mean,mean,p99:sorted[Math.ceil(.99*times.length)-1]};
}
export async function playComparison(game,mode){
 const status=byId('compareStatus'),panel=byId('comparePanel'),review=game.review;
 review.pause();panel.hidden=false;byId('hud').hidden=true;
 let timer;
 let record;
 const back=()=>{
  const url=new URL(location.href);url.search=record?.returnTo??'?map=vale';
  location.replace(url);
 };
 byId('compareExit').onclick=back;
 try{
  record=JSON.parse(sessionStorage.getItem(key));
  const modes=record?.modes??baseModes,slot=modes.indexOf(mode);
  if(!record||slot!==record.results.length)throw Error('Start a new comparison from the Pinevale tab.');
  const {renderWidth,renderHeight}=game.graphics.info;
  const size=renderWidth+' × '+renderHeight;
  const shaderFailure=()=>game.renderer.info.programs?.some(program=>program.diagnostics?.runnable===false)??false;
  if(slot&&record.results[0].size!==size)throw Error('Window size changed. Restart the comparison.');
  const samples=[],segments=[32,1870,3480,6080];
  const gl=game.renderer.isWebGPURenderer?null:game.renderer.getContext();
  if((game.renderer.isWebGPURenderer?'webgpu':'webgl')!==record.renderer)throw Error('Graphics API changed. Restart the comparison.');
  if(slot&&!game.track.bake.stats.probes)throw Error('This device could not capture the HDR probes.');
  timer=gpuTimer(game.renderer);
  let interrupted=false;
  document.addEventListener('visibilitychange',()=>{interrupted=true;});
  window.addEventListener('resize',()=>{interrupted=true;});
  for(const [i,z] of segments.entries()){
   status.textContent=labels[mode]+'  ·  Run '+(slot+1)+'/'+modes.length+'  ·  Sector '+(i+1)+'/4';
   await frame();
   review.reset(z);await game.track.bake?.update?.(z);review.advance(45);review.setSpeed(36);
   let last;
   for(let f=0;f<=84;f++){
    const now=await frame();
    if(interrupted||document.hidden)throw Error('Keep the tab visible at the same size during all three runs.');
    if(f===12&&(gl?.isContextLost()||shaderFailure()))throw Error('Graphics error during comparison.');
    if(f>12)samples.push(now-last);
    last=now;
    if(f<84){
     const measuring=f>=12&&timer?.begin();
     try{review.advance(2,{gas:.12});}finally{if(measuring)timer.end();}
    }
   }
  }
  if(gl?.isContextLost()||shaderFailure())throw Error('Graphics error during comparison.');
  const gpu=timer?.average()??null;
  record.results.push({...timingStats(samples),size,gpu});
  sessionStorage.setItem(key,JSON.stringify(record));
  if(slot<modes.length-1){launch(modes[slot+1],true,record.renderer);return;}
  status.textContent=size+'  ·  288 frames per mode  ·  Clear weather';
  const table=byId('compareResults');
  for(const [i,row] of record.results.entries()){
   const tr=table.tBodies[0].insertRow();
   const delta=100*(row.fps/record.results[0].fps-1);
   const change=i?(delta>=0?'+':'')+delta.toFixed(1)+'%':'Base';
   const cells=[labels[modes[i]],row.fps.toFixed(1),change,row.mean.toFixed(2),row.p99.toFixed(2),row.gpu?.toFixed(2)??'—'];
   for(const value of cells)tr.insertCell().textContent=value;
  }
  table.hidden=false;
  byId('compareNote').textContent='FPS change is relative to Dynamic. Display refresh can cap FPS. '+
   (record.results.some(r=>r.gpu==null)?'A dash means GPU timing was unavailable.':'GPU time is sampled every sixth frame when available.');
 }catch(error){status.textContent=error.message;byId('compareNote').textContent='Comparison stopped.';}
 finally{timer?.reset();}
 byId('compareExit').textContent='Return to Pinevale';
}
