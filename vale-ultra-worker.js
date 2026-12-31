import {readVale,valeSurvey} from './vale-stage.js?v=vale2';
import {createLocalUltraBake} from './vale-ultra-bake.js?v=filtered2';
let bake;
// Serialize requests, including initialization, to avoid overlapping allocations.
let queue=Promise.resolve();
self.onmessage=({data:m})=>{queue=queue.then(async()=>{
 try{
  let result;
  if(m.type==='init'){
   const [survey,index,scenery]=await Promise.all([readVale('survey.bin'),readVale('stage.json'),m.style==='original'?readVale('scenery.bin'):null]);
   const track=valeSurvey({survey,index,scenery});track.grassStyle=m.style;
   bake=await createLocalUltraBake(track,m.config,new Uint8Array(m.bits),new Uint8Array(m.ambient),m.mobile);
   result=bake.cover.buffer;
  }else if(m.type==='sector'&&bake){result=await bake.sector(m.layer);}
  else throw Error('Ultra worker not initialized');
  self.postMessage({id:m.id,result},[result]);
 }catch(e){self.postMessage({id:m.id,error:String(e?.message??e)});}
});};
