import * as T from 'three';
import {createLocalUltraBake} from './vale-ultra-bake.js?v=filtered2';
import {createWorkerUltraBake} from './vale-ultra-worker-client.js?v=filtered2';
import {readVale} from './vale-stage.js?v=vale2';

// 192 m receiver strip, covering the authored sun archive and grass margin. Only the
// five adjacent sectors are resident; the complete route's cover samples are small.
export const ULTRA_LIGHT=Object.freeze({version:2,width:4096,height:2048,span:192,sectorLength:96,layers:82,ambientWidth:512,ambientHeight:256,coverWidth:512,coverHeight:256,range:150,softness:.12,resident:5,probeSize:256});
export const ULTRA_BANDS=16;
export const ULTRA_AMBIENT_PAGE_HEIGHT=130;
function arrayTexture(width,height,layers,channels){
 const texture=new T.DataArrayTexture(new Uint8Array(width*height*layers*channels),width,height,layers);
 texture.format=channels===1?T.RedFormat:T.RGBAFormat;texture.magFilter=texture.minFilter=T.LinearFilter;
 // Each band is uploaded independently. A coarse full-route atlas supplies
 // filtered distant lighting without regenerating every ring-buffer mip.
 texture.generateMipmaps=false;return texture;
}
export function ultraSector(z,config=ULTRA_LIGHT){return T.MathUtils.clamp(Math.floor((z+96)/config.sectorLength),0,config.layers-1);}
export function createUltraResidency(config,readSector,cover){
 const {width,height,ambientWidth,ambientHeight,layers,resident}=config,bands=ULTRA_BANDS;
 const coarseWidth=ambientWidth-2,coarseHeight=ULTRA_AMBIENT_PAGE_HEIGHT-2,pageHeight=coarseHeight+2;
 const sun=arrayTexture(width,height/bands+2,resident*bands,1),ambient=arrayTexture(ambientWidth,pageHeight,resident*bands+layers,4);
 // Pack the full-route fallback into unused ambient layers. This keeps the
 // terrain shader within WebGPU's 16 sampled-texture binding limit.
 for(let sector=0;cover&&sector<layers;sector++){
  const page=resident*bands+sector;
  for(let j=-1;j<=coarseHeight;j++)for(let i=-1;i<=coarseWidth;i++){
   const x=Math.floor((Math.max(0,Math.min(coarseWidth-1,i))+.5)*config.coverWidth/coarseWidth);
   const y=Math.floor(Math.max(0,Math.min(coarseHeight-1,j))*config.coverHeight/coarseHeight);
   const k=((page*pageHeight+j+1)*ambientWidth+i+1)*4,a=((sector*config.coverHeight+y)*config.coverWidth+x)*3,b=a+config.coverWidth*3;
   for(let c=0;c<3;c++)ambient.image.data[k+c]=(cover[a+c]+cover[Math.min(((sector+1)*config.coverHeight*config.coverWidth-1)*3+c,b+c)]+1)>>1;
   ambient.image.data[k+3]=255;
  }
  ambient.addLayerUpdate(page);
 }
 ambient.needsUpdate=true;
 const slotIds=Array(resident).fill(-1),slotWeights=Array(resident).fill(0),sunBytes=width*height,ambientBytes=ambientWidth*ambientHeight*2;
 let centre=-1,wanted=[],loading=null,error=null;
 const stats={uploadBytes:0,maxUploadBytes:0};
 function copyBand(texture,source,slot,band,w,h,channels){
  const rows=h/bands,rowBytes=w*channels,layer=slot*bands+band,targetChannels=channels===1?1:4,targetRow=w*targetChannels,offset=layer*texture.image.height*targetRow;
  for(let j=-1;j<=rows;j++){
   const row=Math.max(0,Math.min(h-1,band*rows+j)),src=row*rowBytes,dst=offset+(j+1)*targetRow;
   if(channels===1)texture.image.data.set(source.subarray(src,src+rowBytes),dst);
   else for(let i=0;i<w;i++){texture.image.data[dst+i*4]=source[src+i*2];texture.image.data[dst+i*4+1]=source[src+i*2+1];}
  }
  texture.addLayerUpdate(layer);texture.needsUpdate=true;
  return texture.image.height*targetRow;
 }
 async function commit(sector,data,initial){
  if(data.byteLength!==sunBytes+ambientBytes)throw Error('Incorrect Ultra sector '+sector);
  const slot=sector%resident,bytes=new Uint8Array(data),direct=bytes.subarray(0,sunBytes),indirect=bytes.subarray(sunBytes);
  slotIds[slot]=-1;slotWeights[slot]=0;
  for(let band=0;band<bands;band++){
   if(!initial)await new Promise(requestAnimationFrame);
   if(!wanted.includes(sector))return;
   stats.uploadBytes=copyBand(sun,direct,slot,band,width,height,1)+copyBand(ambient,indirect,slot,band,ambientWidth,ambientHeight,2);
   stats.maxUploadBytes=Math.max(stats.maxUploadBytes,stats.uploadBytes);
  }
  slotIds[slot]=sector;slotWeights[slot]=initial?1:0;
 }
 function select(z){
  const next=ultraSector(z,config);if(next===centre)return;
  centre=next;error=null;wanted=[];
  for(let offset=0;offset<=Math.floor(resident/2);offset++)for(const sector of offset===0?[next]:[next+offset,next-offset])if(sector>=0&&sector<layers)wanted.push(sector);
 }
 async function fill(initial=false){
  for(;;){
   const sector=wanted.find(s=>slotIds[s%resident]!==s);if(sector===undefined)return;
   const bytes=await readSector(sector);
   if(wanted.includes(sector))await commit(sector,bytes,initial);
  }
 }
 function update(z,dt=1/60){
  select(z);
  for(let i=0;i<resident;i++)if(slotIds[i]>=0)slotWeights[i]=Math.min(1,slotWeights[i]+Math.min(.1,dt)*4);
  if(loading||error||!wanted.some(s=>slotIds[s%resident]!==s))return loading;
  loading=fill().catch(e=>{error=e;console.warn('Ultra light sector:',e.message);}).finally(()=>{loading=null;});
  return loading;
 }
 async function initialize(z){select(z);await fill(true);}
 function sampleSun(sector,u,t){
  const slot=sector%resident;if(slotIds[slot]!==sector)return undefined;
  const rows=height/bands,row=Math.min(height-1,Math.floor(t*height)),x=Math.min(width-1,Math.floor(u*width));
  const layer=slot*bands+Math.floor(row/rows),y=row%rows+1;
  return sun.image.data[(layer*sun.image.height+y)*width+x]/255;
 }
 return {sun,ambient,slotIds,slotWeights,initialize,update,sampleSun,stats,get ready(){return wanted.filter(s=>slotIds[s%resident]===s).length;}};
}
export async function loadUltraLight(renderer,treeStyle,track){
 const config=ULTRA_LIGHT;
 const max=renderer.isWebGPURenderer?renderer.backend.device.limits.maxTextureDimension2D:renderer.capabilities.maxTextureSize;
 if(max<config.width)throw Error('This GPU cannot allocate the Ultra shadow atlas');
 const prefix=treeStyle==='ponderosa'?'pines/':'';
 const [bits,ambient]=await Promise.all(['sun.bin','ambient.bin'].map(name=>readVale(prefix+name)));
 const bake=typeof Worker!=='undefined'&&(track.grassStyle==='original'||typeof OffscreenCanvas!=='undefined')
  ?await createWorkerUltraBake(track,config,bits,ambient)
  :await createLocalUltraBake(track,config,new Uint8Array(bits),new Uint8Array(ambient),track.ultraMobile);
 const residency=createUltraResidency(config,bake.sector,bake.cover);
 try{await residency.initialize(track.spawn.z);}catch(error){bake.dispose?.();residency.sun.dispose();residency.ambient.dispose();throw error;}
 return {cover:bake.cover,residency,config};
}
