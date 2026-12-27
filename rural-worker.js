import {makeTrack,tileData} from './rural-data.js';

const track=makeTrack();
self.onmessage=({data:{key,tx,tz,treeCount,plantCount}})=>{
 const job=tileData(track,tx,tz,treeCount,plantCount);
 let step;
 do{step=job.next();}while(!step.done);
 const tile=step.value;
 const {p,uv,bl,norm,grid}=tile;
 const buffers=[p,uv,bl,norm,grid,...tile.treeLists,...tile.plantLists].map(a=>a.buffer);
 self.postMessage({key,tile},buffers);
};
