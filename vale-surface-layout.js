// Authored station ranges in the survey's Z coordinate. The real travelled
// distance is slightly longer because the road curves between these stations.
export const VALE_SURFACES=Object.freeze([
 {start:-Infinity,type:'gravel'},
 {start:780,type:'dirt'},
 {start:1030,type:'mud'},
 {start:1130,type:'dirt'},
 {start:1270,type:'mud'},
 {start:1380,type:'dirt'},
 {start:1460,type:'gravel'},
 {start:2130,type:'asphalt'},
 {start:2840,type:'dirt'},
 {start:3150,type:'mud'},
 {start:3270,type:'dirt'},
 {start:3640,type:'gravel'},
 {start:4410,type:'asphalt'},
 {start:5120,type:'gravel'},
 {start:5820,type:'dirt'},
 {start:6100,type:'mud'},
 {start:6220,type:'dirt'},
 {start:6530,type:'asphalt'},
 {start:7180,type:'gravel'}
]);
export const SURFACE_TRANSITION=12;
export const ROAD_MASK=Object.freeze({width:128,rows:512,pages:64,xMin:-6,xSpan:12,zMin:-128,step:.25});
export const smooth=(a,b,x)=>{const q=Math.max(0,Math.min(1,(x-a)/(b-a)));return q*q*(3-2*q);};
// Ragged, curved material boundaries. Use the same coordinates on the wheel
// contacts and in the terrain shader, including a continuous transition.
export function surfaceStation(z,offset){return z+2.5*Math.sin(offset*.65+z*.02)+1.2*Math.sin(offset*1.7+z*.007);}
export function valeSurfaceAt(z,offset=0){
 const s=surfaceStation(z,offset),w=SURFACE_TRANSITION;
 for(let i=1;i<VALE_SURFACES.length;i++){
  const boundary=VALE_SURFACES[i].start,previous=VALE_SURFACES[i-1].type;
  if(s<boundary-w)return {from:previous,to:previous,mix:0};
  if(s<boundary+w)return {from:previous,to:VALE_SURFACES[i].type,mix:smooth(boundary-w,boundary+w,s)};
 }
 const last=VALE_SURFACES.at(-1).type;return {from:last,to:last,mix:0};
}
export function valeAsphaltWeight(z,offset=0){
 const s=valeSurfaceAt(z,offset);return (s.from==='asphalt'?1-s.mix:0)+(s.to==='asphalt'?s.mix:0);
}
export function roadMaskData(buffer){
 if(!buffer)return null;
 const data=buffer instanceof Uint8Array?buffer:new Uint8Array(buffer),{width,rows,pages}=ROAD_MASK;
 if(data.length!==width*(rows+2)*pages*4)throw Error('Incorrect Pinevale road mask size');return data;
}
// Linear sample with the same halo rows and texel centres as the GPU array.
export function sampleValeRoadMask(data,offset,z){
 if(!data||Math.abs(offset)>ROAD_MASK.xSpan/2||z<ROAD_MASK.zMin||z>=ROAD_MASK.zMin+ROAD_MASK.rows*ROAD_MASK.pages*ROAD_MASK.step)return {wear:0,tracks:0,puddle:0,repair:0};
 const {width,rows,step,xMin,xSpan,zMin}=ROAD_MASK,global=(z-zMin)/step,page=Math.floor(global/rows);
 const px=Math.max(0,Math.min(width-1,(offset-xMin)/xSpan*width-.5)),py=global-page*rows+.5;
 const ix=Math.floor(px),iy=Math.floor(py),tx=px-ix,ty=py-iy,jx=Math.min(width-1,ix+1),stride=width*4;
 const a=(page*(rows+2)+iy)*stride+ix*4,b=(page*(rows+2)+iy)*stride+jx*4;
 const channel=c=>(data[a+c]*(1-tx)*(1-ty)+data[b+c]*tx*(1-ty)+data[a+stride+c]*(1-tx)*ty+data[b+stride+c]*tx*ty)/255;
 return {wear:channel(0),tracks:channel(1),puddle:channel(2),repair:channel(3)};
}
export function valePuddle(mask,wet){return smooth(.18,.72,mask-(1-wet)*.65)*smooth(.05,.45,wet);}
export function valeSnowFraction(cover,wear){const snow=Math.max(0,Math.min(1,-cover));return Math.sqrt(snow)*(1-wear*(.52-.26*snow));}
export function valePackedSnow(wear,asphalt){return Math.max(smooth(.12,.70,wear),asphalt*.72);}
