// Fixed 72 m tiles, x-major heightfields. Every terrain LOD retains every
// vertex on the 18 m patch seams. Use those seams as opaque occluders, never
// canopy estimates, previous frame depth or the full-detail interior mesh.
import * as T from 'three';
const step=1.125, width=65, span=18;
export function createValeVisibility(){
 const tiles=new Array(684),eye=new T.Vector3();
 let active=false;
 function tile(x,z){
  return x>=-3&&x<3&&z>=-3&&z<111?tiles[(z+3)*6+x+3]:null;
 }
 function begin(camera,chunks){
  active=false;
  if(!camera.isPerspectiveCamera||camera.near>.5)return;
  const m=camera.projectionMatrix.elements;
  if(camera.near*Math.hypot(1,(1+Math.abs(m[8]))/m[0],(1+Math.abs(m[9]))/m[5])>.6)return;
  eye.setFromMatrixPosition(camera.matrixWorld);
  tiles.fill(null);
  for(const c of chunks.values())tiles[(c.tz+3)*6+c.tx+3]=c.grid;
  // Refuse to cull from underground or with a clipped foreground. The
  // patch at the eye is always full detail (<42 m). Find a
  // complete rectangle around it so a sight line never crosses a tile gap.
  const x=Math.floor(eye.x/72),z=Math.floor(eye.z/72),grid=tile(x,z);
  if(!grid)return;
  for(let i=Math.floor((eye.x-.6)/step);i<=Math.ceil((eye.x+.6)/step);i++)
   for(let j=Math.floor((eye.z-.6)/step);j<=Math.ceil((eye.z+.6)/step);j++){
    const a=Math.floor(i/64),b=Math.floor(j/64),g=tile(a,b);
    if(!g||g[(i-a*64)*width+j-b*64]>=eye.y-.6)return;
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
  const sign=lo>origin?1:-1;
  const near=sign>0?lo-origin:origin-hi,far=sign>0?hi-origin:origin-lo;
  if(near<=1)return false;
  const low=(left-lateral)/(left<lateral?near:far);
  const high=(right-lateral)/(right>lateral?near:far);
  const rise=(top-eye.y)/(top>eye.y?near:far);
  // Project the whole box onto each intervening seam. A single lower
  // vertex anywhere in the interval fails the test for that seam.
  for(let line=Math.floor((origin*sign+1)/span)*span+span;line<origin*sign+near-.05;line+=span){
   const d=line-origin*sign,h=eye.y+d*rise+.08;
   const a=Math.floor((lateral+d*low-.02)/step),b=Math.ceil((lateral+d*high+.02)/step);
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
  const {min:a,max:b}=box;
  if(a.x<=xmin||b.x>=xmax||a.z<=zmin||b.z>=zmax)return false;
  return blocked(true,eye.z,eye.x,a.z,b.z,a.x,b.x,b.y)||blocked(false,eye.x,eye.z,a.x,b.x,a.z,b.z,b.y);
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
