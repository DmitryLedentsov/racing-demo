import {loadVale,readVale} from './vale-stage.js?v=vale2';
import {resolveLight} from './vale-light-data.js';

// One layer at a time bounds transient bitmap memory. Flip while drawing so
// the CPU copies an entire layer at once, including the packed data channels.
async function groundLayers({root,depth,small,compact}){
 const result={},suffix=small?'_mobile':'';
 for(const kind of ['color','data']){
  const sourceSize=(kind==='color'?2048:1024)/(small?2:1);
  const size=compact?512:sourceSize,layerBytes=size*size*4;
  const bytes=result[kind]=new Uint8Array(depth*layerBytes);
  const canvas=typeof document==='undefined'?new OffscreenCanvas(size,size):document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.setTransform(1,0,0,-1,0,size);
  for(let i=0;i<depth;i++){
   const url=new URL('nw_layer_'+i+'_'+kind+suffix+'.webp',root);
   let image;
   if(typeof document==='undefined'){
    const response=await fetch(url);
    if(!response.ok)throw Error('Missing terrain layer '+url);
    image=await createImageBitmap(await response.blob());
   }else{
    image=new Image();image.src=url.href;await image.decode();
   }
   try{
    if(image.width!==sourceSize||image.height!==sourceSize)throw Error('Incorrect layer dimensions '+url);
    ctx.clearRect(0,0,size,size);ctx.drawImage(image,0,0,size,size);
    bytes.set(ctx.getImageData(0,0,size,size).data,i*layerBytes);
   }finally{image.close?.();}
  }
  canvas.width=canvas.height=1;
 }
 return result;
}

export async function readAsset(job){
 const {kind,prefix,high}=job;
 if(kind==='stage')return loadVale(true);
 if(kind==='road'){const size=job.small?512:1024;const [color,data]=await Promise.all([readVale('road/color-'+size+'.bin'),readVale('road/data-'+size/2+'.bin')]);return {color,data};}
 if(kind==='ground')return groundLayers(job);
 if(kind==='probes')return readVale(prefix+(high?'probes-high.bin':'probes-standard.bin'));
 if(kind==='light'){
  const [bits,ambient]=await Promise.all(['sun.bin','ambient.bin'].map(name=>readVale(prefix+name)));
  return resolveLight(new Uint8Array(bits),new Uint8Array(ambient),high);
 }
 throw Error('Unknown stage asset '+kind);
}

// Short-lived workers release their decode buffers before driving begins.
// Do not rely on import maps inside module workers.
export async function prepareValeAsset(job){
 if(typeof Worker==='undefined'||job.kind==='ground'&&typeof OffscreenCanvas==='undefined')return readAsset(job);
 let worker;
 try{
  worker=new Worker(new URL('./vale-asset-worker.js',import.meta.url),{type:'module',name:'Pinevale '+job.kind});
  return await new Promise((resolve,reject)=>{
   worker.onerror=e=>{e.preventDefault();reject(Error(e.message||'Worker unavailable'));};
   worker.onmessageerror=()=>reject(Error('Cannot receive stage data'));
   worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.result);
   worker.postMessage(job);
  });
 }catch(error){
  console.warn('Pinevale '+job.kind+' worker fallback',error.message);
 }finally{worker?.terminate();}
 return readAsset(job);
}
