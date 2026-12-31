import {buildValeRoad} from './vale-road-mesh.js';
import {makeTrack,tileData} from './rural-data.js?v=northwood32';

import {loadVale} from './vale-stage.js?v=vale2';
import {grassPlacementRows} from './vale-grass.js?v=grass2';

// Each district has a fixed track and asset catalog. The two consumers may
// request a tile in either order. Never transfer a buffer owned by the cache.
export function createTileProducer(mapId='rural',archive=null){
 const track=makeTrack(mapId,archive),collision=new Map(),visual=new Map();
 function keep(map,key,value,limit){
  map.delete(key);map.set(key,value);
  if(map.size>limit)map.delete(map.keys().next().value);
 }
 function generate({tx,tz,treeCount,plantCount},physicsOnly=false){
  const job=tileData(track,tx,tz,treeCount,plantCount,{physicsOnly});
  let result;
  do{result=job.next();}while(!result.done);
  return result.value;
 }
 function remember({key,grid,props}){keep(collision,key,{grid,props},80);}
 function forPhysics(request){
  const {key,id}=request;
  let data=collision.get(key);
  if(!data){
   const tile=visual.get(key)??generate(request,true);
   data={grid:tile.grid.slice(),props:tile.props};
  }
  keep(collision,key,data,80);
  return {key,id,grid:data.grid.slice(),props:data.props};
 }
 function forDisplay(request){
  const {key}=request,tile=visual.get(key)??generate(request);
  visual.delete(key);
  if(!collision.has(key))remember({key,grid:tile.grid.slice(),props:tile.props});
  if(track.fixed){
   if(request.baked!==undefined){
    const job=buildValeRoad(tile,track,request.baked);
    let result;
    do{result=job.next();}while(!result.done);
    tile.road=result.value;
    // These channels are now packed in road.fixed and road.live.
    delete tile.uv;delete tile.bl;delete tile.norm;delete tile.shade;
   }
   // Archive-backed views must never be detached or sent as a huge shared buffer.
   tile.treeLists=tile.treeLists.map(a=>a.slice());tile.plantLists=tile.plantLists.map(a=>a.slice());
   tile.rocks=tile.rocks.map(a=>Array.from(a));tile.pebbles=tile.pebbles.map(a=>Array.from(a));
   if(request.grassStyle&&request.grassStyle!=='original'&&request.photoCount){
    const lists=Array.from({length:request.photoCount},()=>[]);
    for(const {row} of grassPlacementRows(track,request.tx,request.tz,request.grassStyle,request.mobile?.60:.45,true,lists.length,track.height)){
     for(const [type,x,y,z,sx,sy,sz,a] of row){const c=Math.cos(a),s=Math.sin(a);lists[type].push(c*sx,0,-s*sx,0,0,sy,0,0,s*sz,0,c*sz,0,x,y,z,1);}
    }
    tile.photoMatrices=lists.map(a=>Float32Array.from(a));
   }
  }
  return tile;
 }
 return {remember,forPhysics,forDisplay};
}

if(typeof self!=='undefined'&&typeof document==='undefined'){
 const map=new URL(self.location?.href??import.meta.url).searchParams.get('map');
 const producerReady=map==='vale'?loadVale().then(archive=>createTileProducer(map,archive)).catch(error=>{self.postMessage({error:String(error.message??error)});return null;}):Promise.resolve(createTileProducer(map));
 let physics=null;
 const physicsOnly=new URL(self.location?.href??import.meta.url).searchParams.has('physicsOnly');
 self.onmessage=async({data})=>{
  const producer=await producerReady;if(!producer)return;
  if(data.type==='disconnect'){
   physics?.close();physics=null;return;
  }
  if(data.type==='connect'){
   physics?.close();
   for(const tile of data.seed)producer.remember(tile);
   const port=physics=data.port;
   port.onmessage=({data:request})=>{
    if(port!==physics)return;
    try{const result=producer.forPhysics(request);port.postMessage(result,[result.grid.buffer]);}
    catch(error){port.postMessage({id:request.id,key:request.key,error:String(error.message??error)});}
   };
   return;
  }
  if(physicsOnly)throw Error('Display work sent to collision-only worker');
  const tile=producer.forDisplay(data);
  const {p,uv,bl,norm,grid,road}=tile;
  const geometry=road?[road.live,road.fixed,...road.patches.values(),...(road.vertices?[road.vertices]:[])]:[uv,bl,norm];
  self.postMessage({key:data.key,tile},[p,...geometry,grid,...(tile.shade?[tile.shade]:[]),...tile.treeLists,...tile.plantLists,...(tile.photoMatrices??[])].map(a=>a.buffer));
 };
}
