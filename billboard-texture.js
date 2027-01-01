import * as T from 'three';

const linear=Float32Array.from({length:256},(_,i)=>i<=10?i/3294.6:Math.pow((i/255+.055)/1.055,2.4));
const srgb=Uint8Array.from({length:4097},(_,i)=>Math.round(255*(i/4096<=.0031308?12.92*i/4096:1.055*Math.pow(i/4096,1/2.4)-.055)));

// Transparent texels must retain the neighbouring surface colour: otherwise
// bilinear filtering against black RGB creates dark needles and bark edges.
function bleedEdges({data,width,height}){
 const stride=width*4;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*stride+x*4;
  if(data[i+3])continue;
  let from=-1;
  if(x>0&&data[i-1])from=i-4;
  else if(x+1<width&&data[i+7])from=i+4;
  else if(y>0&&data[i-stride+3])from=i-stride;
  else if(y+1<height&&data[i+stride+3])from=i+stride;
  else if(y>0&&x>0&&data[i-stride-1])from=i-stride-4;
  else if(y>0&&x+1<width&&data[i-stride+7])from=i-stride+4;
  else if(y+1<height&&x>0&&data[i+stride-1])from=i+stride-4;
  else if(y+1<height&&x+1<width&&data[i+stride+7])from=i+stride+4;
  if(from>=0){data[i]=data[from];data[i+1]=data[from+1];data[i+2]=data[from+2];}
 }
}

function downsample({data:source,width,height}){
 const w=Math.max(1,width>>1),h=Math.max(1,height>>1),data=new Uint8Array(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const x0=x*2,y0=y*2,x1=x===w-1?width:x0+2,y1=y===h-1?height:y0+2;
  let a=0,r=0,g=0,b=0;
  for(let sy=y0;sy<y1;sy++)for(let sx=x0;sx<x1;sx++){
   const i=(sy*width+sx)*4,weight=source[i+3];
   a+=weight;r+=linear[source[i]]*weight;g+=linear[source[i+1]]*weight;b+=linear[source[i+2]]*weight;
  }
  const i=(y*w+x)*4;data[i+3]=Math.round(a/((x1-x0)*(y1-y0)));
  if(a){data[i]=srgb[Math.min(4096,Math.round(r/a*4096))];data[i+1]=srgb[Math.min(4096,Math.round(g/a*4096))];data[i+2]=srgb[Math.min(4096,Math.round(b/a*4096))];}
 }
 return {data,width:w,height:h};
}

function preserveCoverage(level,coverage,threshold){
 const {data,width,height}=level,histogram=new Uint32Array(256);
 for(let i=3;i<data.length;i+=4)histogram[data[i]]++;
 const target=coverage*width*height,actual=histogram.subarray(threshold).reduce((n,count)=>n+count,0);
 if(Math.abs(actual-target)<=Math.max(1,target*.02))return;
 let count=0,cutoff=255;
 for(;cutoff>1;cutoff--){count+=histogram[cutoff];if(count>=target)break;}
 const scale=Math.max(.65,Math.min(2,threshold/cutoff));
 for(let i=3;i<data.length;i+=4)if(data[i]<255)data[i]=Math.min(255,Math.round(data[i]*scale));
}

export function billboardMipmaps(data,width,height,alphaTest=.3){
 const levels=[{data,width,height}],threshold=Math.ceil(alphaTest*255);
 let covered=0;
 for(let i=3;i<data.length;i+=4)if(data[i]>=threshold)covered++;
 const coverage=covered/(width*height);
 while(width>1||height>1){
  const next=downsample(levels.at(-1));levels.push(next);width=next.width;height=next.height;
 }
 // Scale after building the chain so coverage changes cannot compound.
 for(let i=0;i<levels.length;i++){
  if(i&&coverage>0&&coverage<1)preserveCoverage(levels[i],coverage,threshold);
  bleedEdges(levels[i]);
 }
 return levels;
}

export function billboardTexture(canvas,alphaTest){
 let map;
 if(alphaTest){
  const {width,height}=canvas,pixels=canvas.getContext('2d').getImageData(0,0,width,height).data;
  const data=new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength),stride=width*4,row=new Uint8Array(stride);
  // DataTexture receives bottom-up rows on both renderers, avoiding browser
  // canvas premultiplication during later texture uploads.
  for(let y=0;y<Math.floor(height/2);y++){
   const a=y*stride,b=(height-y-1)*stride;row.set(data.subarray(a,a+stride));data.copyWithin(a,b,b+stride);data.set(row,b);
  }
  map=new T.DataTexture(data,width,height,T.RGBAFormat,T.UnsignedByteType);
  map.mipmaps=billboardMipmaps(data,width,height,alphaTest);map.generateMipmaps=false;
  canvas.width=canvas.height=1;
 }else map=new T.CanvasTexture(canvas);
 map.colorSpace=T.SRGBColorSpace;map.anisotropy=16;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;map.needsUpdate=true;
 return map;
}
