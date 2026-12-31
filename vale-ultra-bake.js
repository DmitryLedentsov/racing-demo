import {grassPlacementRows,grassCardSize,grassCards,grassBlades} from './vale-grass.js?v=grass2';
import {TILE} from './rural-data.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const yieldFrame=()=>new Promise(r=>setTimeout(r,0));
// Reproject the existing static visibility into the local Ultra atlas. Grass
// is rasterized at runtime using the same deterministic placement as road.js.
export async function createLocalUltraBake(track,config,bits,ambient,mobile=false){
 const {width:w,height:h,ambientWidth:aw,ambientHeight:ah,coverWidth:cw,coverHeight:ch,layers,span}=config;
 if(bits.length!==1024*2048*layers/8||ambient.length!==128*256*layers*2)throw Error('Incorrect Vale base lighting');
 const style=track.grassStyle??'natural';
 const alpha=style==='original'?[]:await Promise.all([0,1,2].map(async i=>{
  const path=style==='natural'?`assets/vale/pines/grass-v2-${i}.webp`:`assets/grass/clump${i}.webp`;
  const response=await fetch(new URL(path,import.meta.url));if(!response.ok)throw Error('Missing grass texture '+path);
  const image=await createImageBitmap(await response.blob());const canvas=typeof OffscreenCanvas!=='undefined'?new OffscreenCanvas(128,128):document.createElement('canvas');canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0,128,128);image.close();return ctx.getImageData(0,0,128,128).data;
 }));
 const geometry=[0,1,2].map(i=>{const s=grassCardSize(style,i);return style==='original'?grassBlades(i):grassCards(s.width,s.height);});
 // The original visibility has one bit per 4.6875 cm of road surface.
 // Interpolate the actual source samples, including adjacent survey sectors.
 const bit=(x,z)=>{const k=z*1024+x;return (bits[k>>3]>>(k&7))&1;};
 function direct(layer,x,t){
  const u=x/48+.5;if(u<=0||u>=1)return 255;
  const xx=clamp(u*1024-.5,0,1023),zz=clamp((layer+t)*2048-.5,0,layers*2048-1);
  const i=Math.floor(xx),j=Math.floor(zz),a=xx-i,b=zz-j,nx=Math.min(1023,i+1),nz=Math.min(layers*2048-1,j+1);
  const value=(1-b)*((1-a)*bit(i,j)+a*bit(nx,j))+b*((1-a)*bit(i,nz)+a*bit(nx,nz));
  const fade=clamp((.5-Math.abs(u-.5))/.12,0,1);
  return 255*(1-fade*(1-value));
 }
 function base(layer,x,t){
  const u=x/48+.5;if(u<=0||u>=1)return [255,255,0];
  const xx=clamp(u*128-.5,0,127),zz=clamp((layer+t)*256-.5,0,layers*256-1);
  const i=Math.floor(xx),j=Math.floor(zz),a=xx-i,b=zz-j,nx=Math.min(127,i+1),nz=Math.min(layers*256-1,j+1);
  const sample=c=>((1-b)*((1-a)*ambient[(j*128+i)*2+c]+a*ambient[(j*128+nx)*2+c])+b*((1-a)*ambient[(nz*128+i)*2+c]+a*ambient[(nz*128+nx)*2+c]));
  const fade=clamp((.5-Math.abs(u-.5))/.12,0,1);
  const dx=span/cw*.27,dz=.27/ch;
  const sun=(direct(layer,x-dx,t-dz)+direct(layer,x+dx,t-dz)+direct(layer,x-dx,t+dz)+direct(layer,x+dx,t+dz))*.25;
  return [sun,255-fade*(255-sample(0)),fade*sample(1)];
 }
 // A pair of separable box filters produces a continuous penumbra, including
 // the grass silhouette. Use row-major sums to keep the worker cache hot.
 function soften(source,width,height,radius,tmp,sums){
  sums.fill(0);const diameter=2*radius+1;
  for(let y=0;y<height;y++){
   const start=y*width;let sum=0;
   for(let x=-radius;x<=radius;x++)sum+=source[start+clamp(x,0,width-1)];
   for(let x=0;x<width;x++){
    tmp[start+x]=Math.round(sum/diameter);
    sum+=source[start+Math.min(width-1,x+radius+1)]-source[start+Math.max(0,x-radius)];
   }
  }
  for(let y=-radius;y<=radius;y++){const start=clamp(y,0,height-1)*width;for(let x=0;x<width;x++)sums[x]+=tmp[start+x];}
  for(let y=0;y<height;y++){
   const start=y*width,add=Math.min(height-1,y+radius+1)*width,remove=Math.max(0,y-radius)*width;
   for(let x=0;x<width;x++){source[start+x]=Math.round(sums[x]/diameter);sums[x]+=tmp[add+x]-tmp[remove+x];}
  }
 }
 const cover=new Uint8Array(cw*ch*layers*3);
 for(let l=0;l<layers;l++){
  for(let j=0;j<ch;j++)for(let i=0;i<cw;i++)cover.set(base(l,((i+.5)/cw-.5)*span,(j+.5)/ch),((l*ch+j)*cw+i)*3);
  if(l%4===0)await yieldFrame();
 }
 async function sector(layer){
  const z0=layer*96-96,bytes=new Uint8Array(w*h+aw*ah*2),border=6,rows=h+2*border,sun=new Uint8Array(w*rows);
  sun.fill(255);
  const left=Math.max(0,Math.floor((.5-24/span)*w)),right=Math.min(w,Math.ceil((.5+24/span)*w));
  for(let j=0;j<rows;j++){
   for(let i=left;i<right;i++)sun[j*w+i]=Math.round(direct(layer,((i+.5)/w-.5)*span,(j-border+.5)/h));
   if(j%128===0)await yieldFrame();
  }
  for(let j=0;j<ah;j++)for(let i=0;i<aw;i++){const b=base(layer,((i+.5)/aw-.5)*span,(j+.5)/ah),k=w*h+2*(j*aw+i);bytes[k]=b[1];bytes[k+1]=b[2];}
  // Project each grass triangle along the fixed Vale sun onto local terrain.
  function draw(type,x,y,z,sx,sy,sz,angle){
   if(z<z0-3||z>z0+99)return;
   const g=geometry[type],p=g.positions,uv=g.uv,c=Math.cos(angle),s=Math.sin(angle),v=[];
   for(let k=0;k<p.length;k+=3){
    const xx=x+c*p[k]*sx+s*p[k+2]*sz,zz=z-s*p[k]*sx+c*p[k+2]*sz,yy=y+p[k+1]*sy;
    let qx=xx,qz=zz;for(let n=0;n<3;n++){const d=Math.max(0,yy-track.height(qx,qz));qx=xx-67/66*d;qz=zz+34/66*d;}
    v.push([((qx-track.center(qz))/span+.5)*w-.5,(qz-z0)/96*h-.5+border,uv[k/3*2],uv[k/3*2+1]]);
   }
   for(let k=0;k<g.indices.length;k+=3){const a=v[g.indices[k]],b=v[g.indices[k+1]],c=v[g.indices[k+2]],dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1],det=dx*ey-dy*ex;if(Math.abs(det)<1e-6)continue;
    for(let j=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1])));j<=Math.min(rows-1,Math.floor(Math.max(a[1],b[1],c[1])));j++)for(let i=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0])));i<=Math.min(w-1,Math.floor(Math.max(a[0],b[0],c[0])));i++){
     const u=((i-a[0])*ey-(j-a[1])*ex)/det,t=(dx*(j-a[1])-dy*(i-a[0]))/det;if(u<0||t<0||u+t>1)continue;
     if(alpha[type]){const U=a[2]+u*(b[2]-a[2])+t*(c[2]-a[2]),V=a[3]+u*(b[3]-a[3])+t*(c[3]-a[3]);if(alpha[type][4*(clamp(Math.floor((1-V)*128),0,127)*128+clamp(Math.floor(U*128),0,127))+3]<82)continue;}
     const at=j*w+i;sun[at]=Math.min(sun[at],95);
    }
   }
  }
  for(let tz=Math.floor((z0-3)/TILE);tz<=Math.floor((z0+99)/TILE);tz++)for(let tx=-3;tx<=2;tx++){
   if(!track.hasTile(tx,tz))continue;
   if(style==='original'){
    const lists=track.tile(tx,tz).plantLists.slice(-3);for(let i=0;i<lists.length;i++)for(let k=0;k<lists[i].length;k+=16){const m=lists[i];draw(i,m[k+12],m[k+13],m[k+14],Math.hypot(m[k],m[k+2]),m[k+5],Math.hypot(m[k+8],m[k+10]),Math.atan2(m[k+8],m[k]));}
   }else for(const {row,pause} of grassPlacementRows(track,tx,tz,style,mobile?.60:.45,true,3,track.height)){for(const p of row)draw(...p);if(pause)await yieldFrame();}
   await yieldFrame();
  }
  const scratch=new Uint8Array(sun.length),sums=new Int32Array(w);soften(sun,w,rows,2,scratch,sums);soften(sun,w,rows,2,scratch,sums);
  bytes.set(sun.subarray(border*w,(border+h)*w));
  return bytes.buffer;
 }
 return {cover,sector};
}
