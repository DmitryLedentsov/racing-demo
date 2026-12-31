// A single worker owns the source archives and all sector rasterization.
export async function createWorkerUltraBake(track,config,bits,ambient){
 const worker=new Worker(new URL('./vale-ultra-worker.js?v=filtered2',import.meta.url),{type:'module',name:'Vale Ultra baker'});
 const pending=new Map();let seq=0,dead=null;
 function fail(error){if(dead)return;dead=error;worker.terminate();for(const p of pending.values())p.reject(error);pending.clear();}
 worker.onmessage=({data})=>{const p=pending.get(data.id);if(!p)return;pending.delete(data.id);if(data.error)p.reject(new Error(data.error));else p.resolve(data.result);};
 worker.onerror=e=>fail(new Error(e.message||'Ultra bake worker failed'));
 worker.onmessageerror=()=>fail(new Error('Ultra bake worker message failed'));
 function request(type,payload,transfer=[]){if(dead)return Promise.reject(dead);return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});try{worker.postMessage({id,type,...payload},transfer);}catch(e){pending.delete(id);reject(e);}});}
 try{
  const cover=await request('init',{config,bits,ambient,style:track.grassStyle??'natural',mobile:!!track.ultraMobile},[bits,ambient]);
  console.info('[Vale Ultra] background baker ready');
  return {cover:new Uint8Array(cover),sector:layer=>request('sector',{layer}),dispose:()=>fail(new Error('Ultra baker disposed'))};
 }catch(e){fail(e);throw e;}
}
