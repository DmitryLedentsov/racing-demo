import {createGPUPerfGraph} from './gpu-perf-graph.js';
import {createGPUMinimap} from './gpu-minimap.js';

// Text, layout, focus, controls and scrolling use the browser's compositor.
// Only the graph and map need drawing surfaces.
export function createGPUUI(hud,compare){
 const find=id=>hud.querySelector('#'+id),graphRoot=find('perfGraph'),mapRoot=find('raceMap');
 const perfGraph=graphRoot?createGPUPerfGraph(graphRoot):null;
 const minimap=mapRoot?createGPUMinimap(mapRoot):null;
 const nodes=Object.fromEntries(['speed','gear','surface','rpm','status','wheels'].map(id=>[id,find(id)]));
 let sceneDirty=false,telemetryUpdates=0;
 const wheelState=[],loads=[];
 let rpm;
 function setText(node,value){value=String(value);if(!node||node.textContent===value)return false;node.textContent=value;return true;}
 function updateTelemetry(data){
  let changed=false;
  for(const key of ['speed','gear','surface','status'])if(setText(nodes[key],data[key]))changed=true;
  if(nodes.rpm&&rpm!==data.rpm){
   rpm=data.rpm;nodes.rpm.style.transform=`scaleX(${rpm})`;changed=true;
  }
  data.wheels.forEach((wheel,i)=>{
   const node=nodes.wheels?.children[i];if(!node)return;
   if(loads[i]!==wheel.load){
    loads[i]=wheel.load;node.style.transform=`scaleX(${wheel.load})`;changed=true;
   }
   const r=Math.round(wheel.color[0]*255),g=Math.round(wheel.color[1]*255),b=Math.round(wheel.color[2]*255),key=(r<<16)|(g<<8)|b;
   if(wheelState[i]!==key){wheelState[i]=key;node.style.backgroundColor=`rgb(${r}, ${g}, ${b})`;changed=true;}
  });
  if(changed)telemetryUpdates++;
 }
 // Changing a setting while the simulation is paused still refreshes the
 // 3D view. Scrolling, dropdowns and focus do not invalidate the scene.
 for(const type of ['input','change','click'])hud.addEventListener(type,event=>{
  if(event.target.id==='showPerf'||event.target.closest('#radioHUD,#touch'))return;
  if(type==='click'&&!event.target.closest('button:not([role=tab]):not(#settings):not(#close)'))return;
  sceneDirty=true;
 });
 compare?.addEventListener('click',()=>{sceneDirty=true;});
 window.addEventListener('resize',()=>{sceneDirty=true;});
 return {sceneRendered(){sceneDirty=false;},needsSceneRender(){return sceneDirty;},updatePerfGraph(history){perfGraph?.update(history);return true;},updateMinimap(data){minimap?.update(data);return true;},updateTelemetry,resetStats(){perfGraph?.reset();minimap?.reset();telemetryUpdates=0;},get enabled(){return true;},get stats(){return {enabled:true,perfGraphUpdates:perfGraph?.updates??0,minimapUpdates:minimap?.updates??0,telemetryUpdates,perfGraphAPI:perfGraph?.api??null,minimapAPI:minimap?.api??null,widgetPixels:(perfGraph?.pixels??0)+(minimap?.pixels??0),widgetDraws:(perfGraph?.updates??0)+(minimap?.updates??0)};}};
}
