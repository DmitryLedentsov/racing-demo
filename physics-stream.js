import {TILE,SEG} from './rural-data.js';

// One outstanding request. Rebuild the desired set only at cell changes.
// The 3x3 neighbourhood gives at least 72 m of lead at a cell boundary.
// A missing tile within 42 m stops integration before the 26 m AI probe.
export function createPhysicsStream(physics,port,{treeCount,plantCount,hasTile=()=>true},onFailure){
 const installed=new Set(),wanted=new Map(),jobs=new MessageChannel(),pendingTiles=new Map();
 let signature='',request=null,sequence=0,cleanup=null,scheduled=false,closed=false;
 let lastSafe=[],critical=true,blocked=true,boot=true,resolve,reject;
 const ready=new Promise((yes,no)=>{resolve=yes;reject=no;});
 const stats={received:0,discarded:0,slices:0,maxSliceMs:0};
 function close(){
  closed=true;port.close();jobs.port1.close();jobs.port2.close();
 }
 function fail(error){
  if(closed)return;
  close();
  if(boot)reject(error);else onFailure(error);
 }
 function schedule(){
  if(!scheduled&&!closed){scheduled=true;jobs.port2.postMessage(null);}
 }
 function refill(){
  if(request||closed)return;
  let best=null,priority=Infinity;
  for(const t of wanted.values()){
   if(installed.has(t.key)||pendingTiles.has(t.key))continue;
   if(t.distance<priority){best=t;priority=t.distance;}
  }
  if(!best)return;
  const {key,tx,tz}=best;
  request={key,tx,tz,id:++sequence};
  port.postMessage({...request,treeCount,plantCount});
 }
 function check(){
  let missing=false,near=false;
  for(const t of wanted.values())if(!installed.has(t.key)){
   missing=true;
   if(t.distance<=42*42)near=true;
  }
  if(!near&&!physics.pending){
   critical=false;lastSafe=physics.anchors.slice();
  }
  // Existing colliders extend to 64 m. Do not outrun a delayed prop update.
  // Coverage is spatial. Eliminating a racer must not invalidate the other
  // cars merely because their array indices have shifted.
  blocked=near||critical||physics.anchors.some(a=>
   !lastSafe.some(b=>(a.x-b.x)**2+(a.z-b.z)**2<24*24));
  if(boot&&!missing&&!blocked){boot=false;resolve();}
 }
 function plan(positions,focus,reset=false){
  if(closed)return false;
  const old=physics.anchors.slice();
  physics.updateAnchors(positions,focus);
  const anchors=physics.anchors;
  if(!reset&&old.length===anchors.length&&anchors.every((a,i)=>a===old[i]))return !blocked;
  if(reset){critical=true;physics.invalidateProps();}
  const key=anchors.map(a=>Math.floor(a.x/TILE)+','+Math.floor(a.z/TILE)).join(';');
  if(key!==signature){
   signature=key;wanted.clear();
   for(const a of anchors){
    const u=Math.floor(a.x/TILE),v=Math.floor(a.z/TILE);
    for(let tz=v-1;tz<=v+1;tz++)for(let tx=u-1;tx<=u+1;tx++){
     const k=tx+','+tz;
     if(hasTile(tx,tz)&&!wanted.has(k))wanted.set(k,{key:k,tx,tz});
    }
   }
  }
  for(const t of wanted.values()){
   t.distance=Infinity;
   if(installed.has(t.key))continue;
   for(const a of anchors){
    const dx=Math.max(0,Math.abs(a.x-(t.tx+.5)*TILE)-TILE/2);
    const dz=Math.max(0,Math.abs(a.z-(t.tz+.5)*TILE)-TILE/2);
    t.distance=Math.min(t.distance,dx*dx+dz*dz);
   }
   if(t.distance<=42*42)critical=true;
  }
  check();refill();schedule();
  return !blocked;
 }
 function record(start){
  stats.slices++;stats.maxSliceMs=Math.max(stats.maxSliceMs,performance.now()-start);
 }
 // Collider changes are serialized by the worker event loop. No tick drains
 // an entire generator, even during startup, a U-turn or a teleport.
 jobs.port1.onmessage=()=>{
  scheduled=false;
  if(closed)return;
  try{
   const start=performance.now();
   for(let n=0;n<48;n++){
    if(pendingTiles.size){
     const [key,t]=pendingTiles.entries().next().value;pendingTiles.delete(key);
     if(wanted.has(key)){
      const collider=physics.createTerrain(t.tx,t.tz,t.grid);physics.registerTerrain(collider);
      physics.addTile(key,t.tx,t.tz,collider,t.props);installed.add(key);stats.received++;
     }else stats.discarded++;
     refill();
    }
    else if(cleanup){if(cleanup.next().done)cleanup=null;}
    else if(!physics.pumpProps()){
     let obsolete;
     for(const key of installed)if(!wanted.has(key)){obsolete=key;break;}
     if(!obsolete)break;
     installed.delete(obsolete);
     cleanup=physics.removeTile(obsolete);
     cleanup.next();
    }
    if(performance.now()-start>=.75)break;
   }
   check();record(start);
   if(pendingTiles.size||cleanup||physics.pending||Array.from(installed).some(k=>!wanted.has(k)))schedule();
  }catch(error){fail(error);}
 };
 port.onmessageerror=()=>fail(new Error('Invalid terrain message'));
 port.onmessage=({data})=>{
  if(closed)return;
  try{
   if(!request||request.id!==data.id||request.key!==data.key)throw Error('Unexpected terrain reply');
   const {tx,tz,key}=request;request=null;
   // Tiles are deterministic for the lifetime of this port. A late reply
   // may be reused only if that exact coordinate is still wanted.
   if(data.error)throw Error(data.error);
   if(wanted.has(key)){
    if(!(data.grid instanceof Float32Array)||data.grid.length!==(SEG+1)**2||!Array.isArray(data.props))throw Error('Invalid terrain data');
    pendingTiles.set(key,{tx,tz,grid:data.grid,props:data.props});
   }else stats.discarded++;
   check();refill();schedule();
  }catch(error){fail(error);}
 };
 return {plan,ready,close,get blocked(){return blocked;},
  status:()=>({...stats,blocked,loaded:installed.size,wanted:wanted.size,pending:!!request||pendingTiles.size>0,queuedTiles:pendingTiles.size,props:physics.activeProps})};
}
