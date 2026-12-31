// A route-wide light-space depth map. Both channels are 16-bit heights:
// terrain in RG and the highest static sun blocker in BA. Tile guard rows
// allow bilinear filtering across the packed atlas boundaries.
export const VOLUME_QUALITY={low:{pitch:2,steps:24},high:{pitch:1,steps:48},ultra:{pitch:.8,steps:80},extreme:{pitch:.5,steps:128}};
export const SUN_X=67/66,SUN_Z=-34/66;
export function volumeLayout(quality){
 const {pitch}=VOLUME_QUALITY[quality],minX=-288,minZ=-320,spanX=576,spanZ=8448;
 const cols=6,slab=128,nx=Math.round(spanX/pitch),nz=Math.round(spanZ/pitch),rows=Math.ceil(spanZ/slab/cols),band=Math.round(slab/pitch);
 return {pitch,minX,minZ,nx,nz,cols,band,rows,width:nx*cols,height:(band+2)*rows};
}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function sampleVolumeHeight(bytes,l,x,z,channel){
 const i=clamp((x-l.minX)/l.pitch-.5,0,l.nx-1),j=clamp((z-l.minZ)/l.pitch-.5,0,l.nz-1);
 const ix=Math.floor(i),iz=Math.floor(j),fx=i-ix,fz=j-iz;
 const slab=Math.floor(iz/l.band),row=Math.floor(slab/l.cols)*(l.band+2)+iz%l.band+1,col=slab%l.cols*l.nx+ix;
 const k=(row*l.width+col)*4+channel,dx=ix<l.nx-1?4:0,dz=l.width*4;
 const at=k=>(bytes[k]*256+bytes[k+1])*256/65535-128;
 return (at(k)*(1-fx)+at(k+dx)*fx)*(1-fz)+(at(k+dz)*(1-fx)+at(k+dz+dx)*fx)*fz;
}
