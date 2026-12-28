import {makeTrack,tileData} from './rural-data.js?v=physics-audit1';

// Each district has a fixed track and asset catalog. The two consumers may
// request a tile in either order. Never transfer a buffer owned by the cache.
export function createTileProducer(mapId='rural'){
 const track=makeTrack(mapId),collision=new Map(),visual=new Map();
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
  return tile;
 }
 return {remember,forPhysics,forDisplay};
}

if(typeof self!=='undefined'&&typeof document==='undefined'){
 const producer=createTileProducer(new URL(self.location?.href??import.meta.url).searchParams.get('map'));
 let physics=null;
 const physicsOnly=new URL(self.location?.href??import.meta.url).searchParams.has('physicsOnly');
 self.onmessage=({data})=>{
  if(data.type==='disconnect'){
   physics?.close();physics=null;return;
  }
  if(data.type==='connect'){
   physics?.close();
   for(const tile of data.seed)producer.remember(tile);
   const port=physics=data.port;
   port.onmessage=({data:request})=>{
    if(port!==physics)return;
    const result=producer.forPhysics(request);
    port.postMessage(result,[result.grid.buffer]);
   };
   return;
  }
  if(physicsOnly)throw Error('Display work sent to collision-only worker');
  const tile=producer.forDisplay(data);
  const {p,uv,bl,norm,grid}=tile;
  self.postMessage({key:data.key,tile},[p,uv,bl,norm,grid,...(tile.shade?[tile.shade]:[]),...tile.treeLists,...tile.plantLists].map(a=>a.buffer));
 };
}
