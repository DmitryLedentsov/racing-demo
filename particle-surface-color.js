import * as T from 'three';
import {valeSurfaceAt,sampleValeRoadMask,valePackedSnow,valeSnowFraction} from './vale-surface-layout.js';
const clamp=T.MathUtils.clamp;
const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
function colorFromPixels(rgba,stride=4,offset=0,count=rgba.length/stride,increment=1){
 let r=0,g=0,b=0,n=0;
 for(let i=0;i<count;i+=increment){const k=offset+i*stride;r+=linear(rgba[k]/255);g+=linear(rgba[k+1]/255);b+=linear(rgba[k+2]/255);n++;}
 return new T.Color(r/n,g/n,b/n);
}
function imageColor(tex,fallback){
 try{
  const c=document.createElement('canvas');c.width=c.height=24;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(tex.image,0,0,24,24);return colorFromPixels(ctx.getImageData(0,0,24,24).data);
 }catch{return new T.Color(fallback);}
}
export function createParticleSurfaceColor(track,textures={}){
 const array=textures.valeRoadColor?.image,layers=[],grids=[],gridSide=16;
 if(array?.data){
  const count=array.width*array.height;
  for(let i=0;i<array.depth;i++){
   layers.push(colorFromPixels(array.data,4,i*count*4,count,Math.max(1,Math.floor(count/2048)+1)));
   const grid=new Float32Array(gridSide*gridSide*3),step=array.width/gridSide;
   for(let z=0;z<gridSide;z++)for(let x=0;x<gridSide;x++)for(const dz of [.25,.75])for(const dx of [.25,.75]){
    const px=Math.floor((x+dx)*step),py=Math.floor((z+dz)*step),source=(i*count+py*array.width+px)*4,target=(z*gridSide+x)*3;
    for(let c=0;c<3;c++)grid[target+c]+=linear(array.data[source+c]/255)*.25;
   }grids.push(grid);
  }
 }
 const fallback={gravel:imageColor(textures.Gravel??textures.gravel,0x96836b),dirt:imageColor(textures.DryGround??textures.ground,0x957653),grass:imageColor(textures.WildGround??textures.ground,0x77714d),mud:imageColor(textures.mud??textures.WildGround,0x63503c),asphalt:new T.Color(0x67696a),snow:new T.Color(0xe1e6e9)};
 const a=new T.Color(),b=new T.Color(),snow=new T.Color(),local=new T.Color(),second=new T.Color();
 function layer(index,x,z,period,out){
  const grid=grids[index],u=((x/period)%1+1)%1,v=((z/period)%1+1)%1,k=(Math.floor(v*gridSide)*gridSide+Math.floor(u*gridSide))*3;
  local.setRGB(grid[k],grid[k+1],grid[k+2]);return out.copy(layers[index]).lerp(local,.38);
 }
 function road(type,mask,wet,x,z,out){
  if(!layers.length)return out.copy(fallback[type]??fallback.dirt);
  if(type==='gravel')return layer(0,x,z,2.4,out).lerp(layer(1,x,z,3.8,second),.30+.58*mask.wear);
  if(type==='dirt')return layer(2,x,z,4.4,out).lerp(layer(3,x,z,2.7,second),clamp(.18+.4*wet+.28*mask.wear,0,.95));
  if(type==='mud')return layer(3,x,z,2.7,out).multiplyScalar(.76);
  return layer(4,x,z,4,out).lerp(layer(5,x,z,6.6,second),mask.repair*.86+(1-mask.wear)*.11);
 }
 function sample(x,z,surface,out){
  const name=surface?.name??'',cover=track.weather?.cover??0,wet=Math.max(0,cover);
  if(name==='MEADOW'||name==='WET GRASS')out.copy(layers[6]??fallback.grass).lerp(layers[7]??fallback.grass,.4);
  else if(track.fixed&&layers.length){
   const info=track.roadInfo(x,z),types=valeSurfaceAt(z,info.offset),mask=sampleValeRoadMask(track.roadMasks,info.offset,z);
   road(types.from,mask,wet,x,z,a);road(types.to,mask,wet,x,z,b);out.copy(a).lerp(b,types.mix);
   if(cover<0){const asphalt=(types.from==='asphalt'?1-types.mix:0)+(types.to==='asphalt'?types.mix:0);snow.copy(layers[8]).lerp(layers[9],valePackedSnow(mask.wear,asphalt));out.lerp(snow,valeSnowFraction(cover,mask.wear));}
  }else{
   const type=name.includes('ASPHALT')||name==='CONCRETE'?'asphalt':name==='GRAVEL'?'gravel':name==='MUD'?'mud':name.includes('SNOW')?'snow':'dirt';out.copy(fallback[type]);
  }
  if(surface?.particle==='mud')out.lerp(layers[3]??fallback.mud,.52);
  if(surface?.particle==='snow')out.lerp(layers[8]??fallback.snow,.62);
  return out.multiplyScalar(1-.25*wet);
 }
 return sample;
}
