import {makeTrack} from './rural-data.js?v=northwood32';
import {botCommand} from './race-core.js?v=drive4';
self.onmessage=({data:m})=>{
 const port=m.port;
 try{
  const track=makeTrack(m.mapId,{survey:m.survey});
  port.onmessage=({data:job})=>{
   try{
    const bot={...job.input.bot},input=botCommand({...job.input,track,bot});
    port.postMessage({type:'result',id:job.id,generation:job.generation,result:{bot,input}});
   }catch(error){port.postMessage({type:'error',message:String(error.message??error)});}
  };
  port.postMessage({type:'ready'});
 }catch(error){port.postMessage({type:'error',message:String(error.message??error)});}
};
