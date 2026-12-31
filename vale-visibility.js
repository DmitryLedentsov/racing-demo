// Fixed 72 m tiles, x-major heightfields. Every terrain LOD retains every
// vertex on the 18 m patch seams. Use those seams as opaque occluders, never
// canopy estimates, previous frame depth or the full-detail interior mesh.
import * as T from 'three';
const step=1.125, width=65, span=18;
export function createValeVisibility(){
 const tiles=new Array(684),eye=new T.Vector3(),position=new T.Vector3();
 // Positive / negative generation numbers encode hidden / visible.
 const cache=new WeakMap();
 let active=false,loaded=0,generation=0,lastRevision;
 function tile(x,z){
  return x>=-3&&x<3&&z>=-3&&z<111?tiles[(z+3)*6+x+3]:null;
 }
 function begin(camera,chunks,revision){
  if(!camera.isPerspectiveCamera||camera.near>.5){active=false;return;}
  const m=camera.projectionMatrix.elements;
  if(camera.near*Math.hypot(1,(1+Math.abs(m[8]))/m[0],(1+Math.abs(m[9]))/m[5])>.6){active=false;return;}
  position.setFromMatrixPosition(camera.matrixWorld);
  position.set(Math.floor(position.x)+.5,Math.floor(position.y*2)*.5+.25,Math.floor(position.z)+.5);
  // Streamed heightfields are immutable. The district can supply a revision
  // so a stationary camera need not walk all resident tiles each pass.
  let changed=loaded!==chunks.size||revision!==lastRevision;
  if(revision===undefined&&!changed)for(const c of chunks.values())if(tile(c.tx,c.tz)!==c.grid){changed=true;break;}
  lastRevision=revision;
  if(!changed&&eye.equals(position)&&active)return;
  active=false;eye.copy(position);generation++;
  if(changed){tiles.fill(null);for(const c of chunks.values())tiles[(c.tz+3)*6+c.tx+3]=c.grid;loaded=chunks.size;}
  // Refuse to cull from underground or with a clipped foreground. The
  // patch at the eye is always full detail (<42 m). Find a
  // complete rectangle around it so a sight line never crosses a tile gap.
  const x=Math.floor(eye.x/72),z=Math.floor(eye.z/72),grid=tile(x,z);
  if(!grid)return;
  for(let i=Math.floor((eye.x-1.1)/step);i<=Math.ceil((eye.x+1.1)/step);i++)
   for(let j=Math.floor((eye.z-1.1)/step);j<=Math.ceil((eye.z+1.1)/step);j++){
    const a=Math.floor(i/64),b=Math.floor(j/64),g=tile(a,b);
    if(!g||g[(i-a*64)*width+j-b*64]>=eye.y-.85)return;
   }
  let l=x,r=x,b=z,t=z;
  while(tile(l-1,z))l--;
  while(tile(r+1,z))r++;
  function full(row){for(let i=l;i<=r;i++)if(!tile(i,row))return false;return true;}
  while(full(b-1))b--;
  while(full(t+1))t++;
  xmin=l*72;xmax=(r+1)*72;zmin=b*72;zmax=(t+1)*72;
  active=true;
 }
 let xmin,xmax,zmin,zmax;
 function blocked(axial,origin,lateral,lo,hi,left,right,top){
  const sign=lo>origin?1:-1,originMin=origin*sign-.5,originMax=origin*sign+.5;
  const targetNear=sign>0?lo:-hi,targetFar=sign>0?hi:-lo;
  if(targetNear-originMax<=1)return false;
  // Prove occlusion for every eye in the 1 x 0.5 x 1 m camera cell.
  // At each seam, the ray interpolation factor is bounded by the extreme
  // eye and target axial coordinates. This lets adjacent frames reuse the
  // result without accidentally hiding a newly exposed object.
  for(let line=Math.floor((originMax+1)/span)*span+span;line<targetNear-.05;line+=span){
   const t0=(line-originMax)/(targetFar-originMax),t1=(line-originMin)/(targetNear-originMin);
   const low=lateral-.5,high=lateral+.5,y=eye.y+.25;
   const a=Math.floor((Math.min(low+(left-low)*t0,low+(left-low)*t1)-.02)/step);
   const b=Math.ceil((Math.max(high+(right-high)*t0,high+(right-high)*t1)+.02)/step);
   const h=Math.max(y+(top-y)*t0,y+(top-y)*t1)+.25;
   const v=sign*line/step,idx=Math.floor(v/64),base=(v-64*idx)*(axial?1:width);
   let pass=true;
   for(let k=a;k<=b;k++){
    const col=Math.floor(k/64),grid=axial?tile(col,idx):tile(idx,col);
    if(!grid||grid[base+(k-col*64)*(axial?width:1)]<=h){pass=false;break;}
   }
   if(pass)return true;
  }
  return false;
 }
 function hidden(box){
  if(!active)return false;
  const previous=lastRevision===undefined?undefined:cache.get(box);
  if(previous===generation||previous===-generation)return previous>0;
  const {min:a,max:b}=box;
  if(a.x<=xmin||b.x>=xmax||a.z<=zmin||b.z>=zmax){if(lastRevision!==undefined)cache.set(box,-generation);return false;}
  const result=blocked(true,eye.z,eye.x,a.z,b.z,a.x,b.x,b.y)||blocked(false,eye.x,eye.z,a.x,b.x,a.z,b.z,b.y);
  if(lastRevision!==undefined)cache.set(box,result?generation:-generation);return result;
 }
 return {begin,hidden};
}

// Include the maximum possible local wind displacement before transforming
// to world space. Keep the extra margin at large world coordinates.
export function instanceBounds(geometry,matrix,wind=0){
 if(!geometry.boundingBox)geometry.computeBoundingBox();
 const box=geometry.boundingBox.clone();
 if(wind){
  const bend=wind*Math.pow(Math.max(0,box.max.y),1.35);
  box.min.x-=bend;box.max.x+=bend;box.min.z-=bend*.6;box.max.z+=bend*.6;
 }
 return box.applyMatrix4(matrix).expandByScalar(.04);
}
