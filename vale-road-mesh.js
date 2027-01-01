// Pure numeric preparation shared by the tile worker and synchronous resets.
import {SEG,TILE,PATCH} from './rural-data.js';
import {roadWearRow,wornRoadRelief} from './vale-wear.js';
import {valeAsphaltWeight} from './vale-surface-layout.js';
export const SUB=8;
const ROW=SEG+1,STEP=TILE/SEG;
function smooth(x,lo,hi){const t=Math.max(0,Math.min(1,(x-lo)/(hi-lo)));return t*t*(3-2*t);}

// The road has several shallow generations of traffic wear. Deep, narrow
// wheel channels are written separately from live wheel contacts below.
export function valeRoadRelief(track,x,z,profile=track.profile(z),wearRow=profile.wearRow){
 const {offset,distance}=track.roadInfo(x,z,profile);
 if(distance>0.65)return 0;
 const edge=1-smooth(distance,-.5,.65);
 const rough=.006*Math.sin(x*8.7+z*4.1)*Math.sin(z*9.4-x*3.3)+.004*Math.sin(x*7.2-z*8.6);
 const wash=.008*Math.sin(z*2.7+x*.63)*Math.sin(x*4.2-z*.9);
 return edge*(wornRoadRelief(offset,z,wearRow)+rough+wash)*(1-.78*(profile.asphalt??valeAsphaltWeight(z)));
}

// Keep patch boundaries linear so adjacent LODs share their edge vertices.
// The original position array remains intact for ground queries and grass.
export function* buildValeRoad({p:pos,norm,uv,bl,shade},track,baked){
 const x0=pos[0],z0=pos[2];
 const refined=new Uint8Array(SEG*SEG),patches=new Map();
 let left=SEG,right=0;
 const inside=(i,j)=>i>=0&&j>=0&&i<SEG&&j<SEG&&refined[j*SEG+i];
 for(let j=0;j<SEG;j++){
  const z=z0+(j+.5)*STEP,p=track.profile(z),extent=(p.width+1.35)/p.invMain;
  const lo=Math.max(0,Math.floor((p.center-extent-x0)/STEP)),hi=Math.min(SEG,Math.ceil((p.center+extent-x0)/STEP));
  for(let i=lo;i<hi;i++){const x=x0+(i+.5)*STEP;if(track.roadInfo(x,z,p).distance<1.35){
   refined[j*SEG+i]=1;left=Math.min(left,i);right=Math.max(right,i+1);
  }}
  if(j%16===15)yield;
 }
 const cells=refined.reduce((n,x)=>n+x,0);
 const profiles=new Map();
 function profile(z){let p=profiles.get(z);if(!p){p=track.profile(z);p.wearRow=roadWearRow(z);p.asphalt=valeAsphaltWeight(z);profiles.set(z,p);}return p;}
 function relief(x,z){return valeRoadRelief(track,x,z,profile(z));}
 const stride=baked?9:8,base=ROW*ROW,capacity=base+cells*((SUB+1)**2-4);
 const fixed=new Float32Array(capacity*stride),live=new Float32Array(capacity*11);
 let count=0,low=Infinity,high=-Infinity;
 function write(x,y,z,nx,ny,nz,adjust){
  const id=count++,k=id*11,f=id*stride,p=profile(z);
  low=Math.min(low,y);high=Math.max(high,y);
  live[k]=x;live[k+1]=y;live[k+2]=z;
  if(adjust){
   const h=.055;
   nx-=(relief(x+h,z)-relief(x-h,z))*ny/(2*h);
   nz-=(relief(x,z+h)-relief(x,z-h))*ny/(2*h);
   const inv=1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
   nx*=inv;ny*=inv;nz*=inv;
  }
  live[k+3]=nx;live[k+4]=ny;live[k+5]=nz;
  fixed[f+6]=(x-p.center)*p.invMain;fixed[f+7]=p.width;
  if(baked)fixed[f+8]=x-p.center;
  return id;
 }
 for(let i=0;i<base;i++){
  const k=i*3,x=pos[k],z=pos[k+2],h=cells?relief(x,z):0;
  write(x,pos[k+1]+h,z,norm[k],norm[k+1],norm[k+2],h!==0);
  const f=i*stride;
  fixed[f]=uv[i*2];fixed[f+1]=uv[i*2+1];
  fixed[f+2]=bl[k];fixed[f+3]=bl[k+1];fixed[f+4]=bl[k+2];fixed[f+5]=shade[i];
  if(i%1024===1023)yield;
 }
 // Index the fine lattice by row. A transferred typed array avoids cloning
 // tens of thousands of Map entries when a new road tile arrives.
 const first=left*SUB,width=cells?(right-left)*SUB+1:0;
 const vertices=cells?new Uint32Array(width*(SEG*SUB+1)):null;
 function vertex(i,j,u,v){
  if(u%SUB===0&&v%SUB===0)return (j+v/SUB)*ROW+i+u/SUB;
  const key=(j*SUB+v)*width+i*SUB+u-first;
  if(vertices[key])return vertices[key];
  const x=x0+(i+u/SUB)*STEP,z=z0+(j+v/SUB)*STEP,a=u/SUB,b=v/SUB,k=j*ROW+i;
  const lower=a+b<=1,l=lower?k:k+ROW+1,m=k+1,r=k+ROW;
  const wa=lower?1-a-b:a+b-1,wb=lower?a:1-b,wc=lower?b:1-a;
  const seam=(u===0&&(i%PATCH===0||!inside(i-1,j)))||(u===SUB&&((i+1)%PATCH===0||!inside(i+1,j)))||
   (v===0&&(j%PATCH===0||!inside(i,j-1)))||(v===SUB&&((j+1)%PATCH===0||!inside(i,j+1)));
  const sample=(array,size,axis)=>array[l*size+axis]*wa+array[m*size+axis]*wb+array[r*size+axis]*wc;
  const y=seam?sample(live,11,1):sample(pos,3,1)+relief(x,z);
  const id=write(x,y,z,sample(norm,3,0),sample(norm,3,1),sample(norm,3,2),true);
  for(let c=0;c<6;c++)fixed[id*stride+c]=sample(fixed,stride,c);
  vertices[key]=id;return id;
 }
 const Index=capacity>65535?Uint32Array:Uint16Array;
 if(cells)for(let z=0;z<SEG;z+=PATCH)for(let x=0;x<SEG;x+=PATCH){
  const indices=[];let detail=false;
  for(let j=z;j<z+PATCH;j++){for(let i=x;i<x+PATCH;i++){
   if(!inside(i,j)){
    const a=j*ROW+i,b=a+ROW;indices.push(a,b,a+1,a+1,b,b+1);continue;
   }
   detail=true;
   for(let v=0;v<SUB;v++)for(let u=0;u<SUB;u++){
    const a=vertex(i,j,u,v),b=vertex(i,j,u,v+1),c=vertex(i,j,u+1,v+1),d=vertex(i,j,u+1,v);
    indices.push(a,b,d,d,b,c);
   }
  }
  if(detail&&j%2===1)yield;
  }
  if(detail)patches.set(z*ROW+x,Index.from(indices));
  yield;
 }
 return {fixed:fixed.subarray(0,count*stride),live:live.subarray(0,count*11),stride,patches,vertices,first,width,low,high};
}
