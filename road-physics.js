import {R} from './physics-dependencies.js';
import {TILE,SEG} from './rural-data.js';

// Physics-only tile lifecycle. No scene objects or vehicle references.
export function createRoadPhysics(world){
 const tiles=new Map(),terrainColliders=new WeakSet();
 function createTerrain(tx,tz,grid){
  return world.createCollider(R.ColliderDesc.heightfield(SEG,SEG,grid,{x:TILE,y:1,z:TILE},R.HeightFieldFlags.FIX_INTERNAL_EDGES)
   .setTranslation((tx+.5)*TILE,0,(tz+.5)*TILE).setFriction(.92));
 }
 function registerTerrain(terrain){terrainColliders.add(terrain);}
 function addTile(key,tx,tz,terrain,props){
  tiles.set(key,{tx,tz,terrain,props:props.map(p=>({...p})),live:0});
  markDirty();
 }
 function* removeTile(key){
  const c=tiles.get(key);if(!c)return;
  // A generator might still be holding this tile across a yield. Cancel it
  // before removal so it cannot install colliders on a retired tile.
  if(propJob)cancelProps();tiles.delete(key);
  world.removeCollider(c.terrain,false);
  terrainColliders.delete(c.terrain);
  for(const p of c.props)if(p.collider){dropProp(p);yield;}
 }
 // A collider is only needed near a racer. Recheck after 4 m of travel.
 // The 64 m margin covers the longest AI probe (26 m), camera and braking.
 // Hysteresis keeps props near the threshold from churning.
 let anchors=[],propsDirty=true,propJob=null,activeProps=0;
 function markDirty(){propsDirty=true;}
 function cancelProps(){propJob?.return();propJob=null;propsDirty=true;}
 function updateAnchors(positions,p){
  let count=0;
  function follow(pos){
   const old=anchors[count];
   if(!old||(old.x-pos.x)**2+(old.z-pos.z)**2>=16){
    anchors[count]={x:pos.x,z:pos.z};
    propsDirty=true;
   }
   count++;
  }
  for(const pos of positions)follow(pos);
  if(!count)follow(p);
  if(anchors.length!==count){anchors.length=count;propsDirty=true;}
 }
 function near(x,z,radius){
  for(const a of anchors)if((a.x-x)**2+(a.z-z)**2<=radius*radius)return true;
  return false;
 }
 function dropProp(p){
  world.removeCollider(p.collider,false);
  p.collider=null;activeProps--;
 }
 function* syncProps(){
  let checked=0;
  for(const c of tiles.values()){
   if(!c.live&&!near((c.tx+.5)*TILE,(c.tz+.5)*TILE,64+TILE))continue;
   for(const p of c.props){
    if(++checked%40===0)yield;
    if(p.collider){
     if(!near(p.x,p.z,80)){dropProp(p);c.live--;yield;}
    }else if(near(p.x,p.z,64)){
     const desc=p.box?R.ColliderDesc.cuboid(...p.box):R.ColliderDesc.cylinder(p.half,p.rad);
     if(p.angle)desc.setRotation({x:0,y:Math.sin(p.angle/2),z:0,w:Math.cos(p.angle/2)});
     p.collider=world.createCollider(desc.setTranslation(p.x,p.y,p.z).setFriction(p.friction??.75));
     c.live++;activeProps++;yield;
    }
   }
  }
 }
 function pumpProps(){
  if(!propsDirty&&!propJob)return false;
  if(!propJob){propsDirty=false;propJob=syncProps();}
  if(propJob.next().done)propJob=null;
  return true;
 }
 function resetAnchors(x,z){anchors=[{x,z}];cancelProps();}
 function flushProps(){cancelProps();const sync=syncProps();while(!sync.next().done){}propsDirty=false;}
 return {createTerrain,registerTerrain,addTile,removeTile,markDirty,invalidateProps:cancelProps,updateAnchors,pumpProps,resetAnchors,flushProps,
  isTerrain:collider=>terrainColliders.has(collider),get anchors(){return anchors;},
  get activeProps(){return activeProps;},get pending(){return !!(propsDirty||propJob);}};
}
