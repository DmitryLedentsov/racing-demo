import * as T from 'three';
import {Fn,If,texture,vec2,vec3,vec4,mat3,float,int,positionWorld,cameraPosition,normalWorldGeometry,mix,smoothstep,cameraViewMatrix} from 'three/tsl';

// Indices match prepare-northwood-layers.py. Independent repeatable layers
// in two arrays avoid exceeding the WebGL fragment sampler limit.
export const GROUND_LAYERS=Object.freeze(['gravel_ground_01','dry_mud_field_001','forrest_ground_01','forest_leaves_02','roots','grass_path_3','mossy_rock']);
const periods=[3.0,2.1,2.0,2.0,1.8,1.25,2.65];
export function groundLayerTexture(data,size,depth,color=false){
 const t=new T.DataArrayTexture(data,size,size,depth);
 t.name='forest/terrain_layers_'+(color?'color':'data');t.colorSpace=color?T.SRGBColorSpace:T.NoColorSpace;
 t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;
 t.generateMipmaps=true;t.anisotropy=4;t.needsUpdate=true;
 return t;
}
export function dummyGroundLayers(){
 const c=new Uint8Array(GROUND_LAYERS.length*4),d=c.slice();
 for(let i=0;i<GROUND_LAYERS.length;i++){c.set([110,100,80,255],i*4);d.set([128,128,220,192],i*4);}
 return {nwColorLayers:groundLayerTexture(c,1,GROUND_LAYERS.length,true),nwDataLayers:groundLayerTexture(d,1,GROUND_LAYERS.length)};
}
export async function loadGroundLayers(root,small){
 const loader=new T.TextureLoader(),suffix=small?'_mobile':'',result={};
 // One decode at a time: avoid retaining 14 full-size RGBA bitmaps.
 for(const [kind,size] of [['color',small?1024:2048],['data',small?512:1024]]){
  const count=GROUND_LAYERS.length,layerBytes=size*size*4,rows=size*4,bytes=new Uint8Array(layerBytes*count);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  for(let i=0;i<count;i++){
   const url=new URL('nw_layer_'+i+'_'+kind+suffix+'.webp',root).href;
   const source=await loader.loadAsync(url);
   if(source.image.width!==size||source.image.height!==size)throw Error('Incorrect Northwood layer dimensions: '+url);
   ctx.clearRect(0,0,size,size);ctx.drawImage(source.image,0,0);
   const p=ctx.getImageData(0,0,size,size).data;
   // Match ordinary GL Image textures: source image top row is v=1.
   for(let y=0;y<size;y++)bytes.set(p.subarray(y*rows,(y+1)*rows),i*layerBytes+(size-1-y)*rows);
   source.dispose();
  }
  canvas.width=canvas.height=1;
  result[kind==='color'?'nwColorLayers':'nwDataLayers']=groundLayerTexture(bytes,size,count,kind==='color');
 }
 return result;
}

// Slope-aware triplanar sample: flat surfaces cost a single projection;
// side projections fade in instead of stretching the top projection.
// Map normal XY is projected into the corresponding world axes and then
// into the true surface tangent plane. Height data is real source height.
export const groundLayerGLSL=`
uniform highp sampler2DArray nwColorLayers,nwDataLayers;
struct NWLayer {vec3 color;vec3 gradient;float rough;float height;};
NWLayer nwEmpty(){return NWLayer(vec3(0.),vec3(0.),0.,0.);}
NWLayer nwMix(NWLayer a,NWLayer b,float w){
 w=clamp(w+(b.height-a.height)*.48*4.*w*(1.-w),0.,1.);
 return NWLayer(mix(a.color,b.color,w),mix(a.gradient,b.gradient,w),mix(a.rough,b.rough,w),mix(a.height,b.height,w));
}
NWLayer nwProject(int layer,vec2 u,vec2 dx,vec2 dy,vec2 v,int axis,float relief){
 vec4 d=textureGrad(nwDataLayers,vec3(u,float(layer)),dx,dy);
 float h=clamp((d.a*255.-128.)/127.,0.,1.);
 if(relief>.005){
  // One bounded, source-backed parallax offset; no raymarch on distant slopes.
  u+=clamp(v*(h-.5)*.032*relief,vec2(-.045),vec2(.045));
  d=textureGrad(nwDataLayers,vec3(u,float(layer)),dx,dy);
 }
 vec2 n=d.rg*2.-1.;
 vec3 g=axis==0?vec3(n.x,0.,n.y):axis==1?vec3(0.,n.y,n.x):vec3(n.x,n.y,0.);
 return NWLayer(textureGrad(nwColorLayers,vec3(u,float(layer)),dx,dy).rgb,g,d.b,h);
}
NWLayer nwLayer(int layer,float period,vec3 p,vec3 N,vec3 V,vec3 dx,vec3 dy,float relief){
 vec3 w=max(abs(N)-.25,vec3(0.));w*=w;w/=max(dot(w,vec3(1.)),.001);
 vec3 q=p/period,a=dx/period,b=dy/period,view=V/max(.38,dot(N,V));
 NWLayer o=nwEmpty(),s;
 // Top projection retains x/z UV orientation of the source textures.
 if(w.y>.001){s=nwProject(layer,q.xz,a.xz,b.xz,view.xz,0,relief);o.color+=s.color*w.y;o.gradient+=s.gradient*w.y;o.rough+=s.rough*w.y;o.height+=s.height*w.y;}
 if(w.x>.001){s=nwProject(layer,q.zy,a.zy,b.zy,view.zy,1,relief);o.color+=s.color*w.x;o.gradient+=s.gradient*w.x;o.rough+=s.rough*w.x;o.height+=s.height*w.x;}
 if(w.z>.001){s=nwProject(layer,q.xy,a.xy,b.xy,view.xy,2,relief);o.color+=s.color*w.z;o.gradient+=s.gradient*w.z;o.rough+=s.rough*w.z;o.height+=s.height*w.z;}
 o.gradient-=N*dot(o.gradient,N);return o;
}
`;
// TSL path uses the same authored arrays, weights, projections and height.
// Texture gradients are evaluated before branching (required by WGSL).
export function nodeGroundLayers(tex,detail,relief,blend,shade,wet){
 const run=Fn(()=>{
  const color=vec3(0).toVar(),gradient=vec3(0).toVar(),rough=float(0).toVar(),weight=float(0).toVar();
  const x=positionWorld.x,z=positionWorld.z,N=normalWorldGeometry.normalize(),dxWorld=positionWorld.dFdx().toVar(),dyWorld=positionWorld.dFdy().toVar();
  const near=smoothstep(35,90,cameraPosition.sub(positionWorld).length()).oneMinus();
  const patch=x.mul(.49).add(z.mul(.29)).sin().mul(z.mul(.61).sub(x.mul(.43)).sin()).mul(.5).add(.5);
  const roadW=blend.r.mul(detail).mul(wet.mul(-.40).add(.78)),forestW=blend.r.oneMinus().mul(detail.greaterThan(.001).select(1,0));
  // Node material uses a stable two-layer road blend plus a forest base and
  // conditional accents. Interpolate source heights, not procedural colors.
  const accum=(i,amount)=>{
   If(amount.greaterThan(.002),()=>{
    const p=positionWorld.div(periods[i]),dx=dxWorld.div(periods[i]),dy=dyWorld.div(periods[i]),weights=N.abs().sub(.25).max(0).pow(2).toVar();weights.divAssign(weights.dot(vec3(1)).max(.001));
    for(const [axis,w] of [['xz',weights.y],['zy',weights.x],['xy',weights.z]]){
     const u=p[axis],a=dx[axis],b=dy[axis];
     // Level sampling in branches avoids nonuniform derivative use; the
     // mip is computed from camera distance, just like node POM.
     If(w.greaterThan(.002),()=>{
      const mip=a.length().max(b.length()).mul(tex.nwDataLayers.image.width).max(1).log2().clamp(0,10),d=texture(tex.nwDataLayers,u).depth(int(i)).level(mip).toVar(),h=d.a.mul(255).sub(128).div(127).clamp();
      const f=smoothstep(14,32,cameraPosition.sub(positionWorld).length()).oneMinus().mul(relief),V=cameraPosition.sub(positionWorld).normalize(),q=u.add(V[axis].div(N.dot(V).max(.38)).mul(h.sub(.5)).mul(.032).mul(f).clamp(-.045,.045));
      const c=texture(tex.nwColorLayers,q).depth(int(i)).level(mip.add(Math.log2(tex.nwColorLayers.image.width/tex.nwDataLayers.image.width))),n=d.rg.mul(2).sub(1),g=axis==='xz'?vec3(n.x,0,n.y):axis==='zy'?vec3(0,n.y,n.x):vec3(n.x,n.y,0);
      const contribution=amount.mul(w);color.addAssign(c.rgb.mul(contribution));gradient.addAssign(g.mul(contribution));rough.addAssign(d.b.mul(contribution));weight.addAssign(contribution);
     });
    }
   });
  };
  const dirt=blend.g.mul(wet.oneMinus()).mul(.86),loose=dirt.oneMinus().mul(roadW);
  accum(0,loose);accum(1,dirt.mul(roadW));
  const rock=smoothstep(.13,.48,N.y.oneMinus()).mul(.90),shoulder=smoothstep(.57,.84,blend.b).mul(near).mul(rock.oneMinus()).mul(.7);
  const roots=detail.greaterThan(.5).select(1,0).mul(shade.oneMinus().smoothstep(.38,.72).mul(patch.smoothstep(.55,.88)).mul(near).mul(.36).mul(rock.oneMinus()).mul(shoulder.oneMinus()));
  const leaves=patch.smoothstep(.24,.72).mul(.83).mul(rock.oneMinus()).mul(shoulder.oneMinus()).mul(roots.oneMinus());
  const base=rock.add(shoulder).add(roots).add(leaves).oneMinus().max(0);
  accum(2,forestW.mul(base));accum(3,forestW.mul(leaves));accum(4,forestW.mul(roots));accum(5,forestW.mul(shoulder));accum(6,forestW.mul(rock));
  const g=gradient.sub(N.mul(gradient.dot(N)));
  return mat3(color,g,vec3(rough,weight,0));
 });
 return run();
}
