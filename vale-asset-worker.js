import {readAsset} from './vale-assets.js';

self.onmessage=async({data})=>{
 try{
  const result=await readAsset(data);
  const transfer=result instanceof ArrayBuffer?[result]:Object.values(result)
   .map(value=>ArrayBuffer.isView(value)?value.buffer:value).filter(value=>value instanceof ArrayBuffer);
  self.postMessage({result},transfer);
 }catch(error){self.postMessage({error:error.message});}
};
