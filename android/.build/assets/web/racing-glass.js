import {localLighting} from './lighting-nodes.js';
import {pixelMaterial} from './world-shaders.js?v=native1';
import * as T from 'three';
import {MeshPhysicalNodeMaterial,MeshBasicNodeMaterial} from 'three/webgpu';
import {normalView,positionView,float,diffuseColor,uniform} from 'three/tsl';

// Lighting Lab V10: measured stock Impala contours in original Paint local axes.
export function addImpalaGlass(body,obj,center,bounds,scale,turn){
 const panes=[];let paintSource=null;
 obj.traverse(o=>{if(o.isMesh&&o.name==='Paint')paintSource=o;});
 if(!paintSource)return panes;
 function pane(name,outline){
  const local=outline.map(x=>new T.Vector3(...x));
  const positions=[],indices=[];
  const nx=name==='Windshield'||name==='Rear glass'?48:32,ny=24;
  function emit(point){
   const v=point.clone().applyMatrix4(paintSource.matrixWorld).sub(new T.Vector3(center.x,bounds.min.y,center.z)).multiplyScalar(scale).applyQuaternion(turn);v.y-=.69;positions.push(v.x,v.y,v.z);
  }
  if(name==='Windshield'||name==='Rear glass'){
   // Four boundary curves, oriented left-to-right and bottom-to-top.
   const ids=name==='Windshield'?[[1,2,3,4,5,6,7],[15,14,13,12,11,10,9],[1,0,15],[7,8,9]]:[[0,15,14,13,12,11,10],[3,4,5,6,7],[0,1,2,3],[10,9,8,7]];
   const curves=ids.map(edge=>new T.CatmullRomCurve3(edge.map(i=>local[i]),false,'centripetal'));
   const [bottom,top,left,right]=curves;
   const A=bottom.getPoint(0),B=bottom.getPoint(1),C=top.getPoint(0),D=top.getPoint(1);
   // Coons patch: blend the four smooth boundaries, subtract the bilinear corners.
   for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
    const u=i/nx,v=j/ny;
    const point=bottom.getPoint(u).multiplyScalar(1-v).addScaledVector(top.getPoint(u),v)
      .addScaledVector(left.getPoint(v),1-u).addScaledVector(right.getPoint(v),u)
      .addScaledVector(A,-(1-u)*(1-v)).addScaledVector(B,-u*(1-v))
      .addScaledVector(C,-(1-u)*v).addScaledVector(D,-u*v);
    emit(point);
   }
   for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const a=j*(nx+1)+i,b=a+1,c=a+nx+1,d=c+1;
    if(name==='Windshield')indices.push(a,b,c,b,d,c);else indices.push(a,c,b,b,c,d);
   }
  }else{
   // Side windows: four boundary curves with a shared indexed grid.
   const front=name.startsWith('Front side');
   const ids=front?[[1,0,9,8],[4,5],[1,2,3,4],[8,7,6,5]]:[[0,1],[4,3],[0,5,4],[1,2,3]];
   const curves=ids.map(edge=>new T.CatmullRomCurve3(edge.map(i=>local[i]),false,'centripetal'));
   const [bottom,top,left,right]=curves;
   const A=bottom.getPoint(0),B=bottom.getPoint(1),C=top.getPoint(0),D=top.getPoint(1);
   for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
    const u=i/nx,v=j/ny;
    const point=bottom.getPoint(u).multiplyScalar(1-v).addScaledVector(top.getPoint(u),v)
      .addScaledVector(left.getPoint(v),1-u).addScaledVector(right.getPoint(v),u)
      .addScaledVector(A,-(1-u)*(1-v)).addScaledVector(B,-u*(1-v))
      .addScaledVector(C,-(1-u)*v).addScaledVector(D,-u*v);
    emit(point);
   }
   for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const a=j*(nx+1)+i,b=a+1,c=a+nx+1,d=c+1;
    if(name.endsWith('1')&&!name.endsWith('-1'))indices.push(a,b,c,b,d,c);else indices.push(a,c,b,b,c,d);
   }
  }
  const g=new T.BufferGeometry();g.userData.glassGrid={nx,ny};g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeVertexNormals();
  const m=new T.Mesh(g,new T.MeshStandardMaterial({transparent:true,opacity:.16,depthWrite:false}));m.name=name;m.renderOrder=10;m.castShadow=false;m.receiveShadow=false;m.userData.generatedGlass=true;body.add(m);panes.push(m);
 }
 pane('Windshield',[[-78.31, -76.01, -41.48], [-91.19, -104.16, -17.21], [-84.71, -106.49, -17.41], [-51.81, -117.6, -17.81], [-0.05, -123.22, -17.78], [51.72, -117.6, -17.81], [84.62, -106.49, -17.41], [91.1, -104.16, -17.21], [78.22, -76.01, -41.48], [65.4, -52.32, -59.71], [59.13, -54.35, -61.01], [28.32, -61.07, -63.28], [-0.05, -63.71, -63.5], [-28.42, -61.07, -63.28], [-59.22, -54.35, -61.01], [-65.49, -52.32, -59.71]]);
 pane('Rear glass',[[-84.09, 148.75, -28.15], [-78.59, 134.12, -39.19], [-71.09, 116.66, -51.94], [-66.25, 105.34, -60.16], [-29.91, 108.44, -62.59], [-0.12, 108.25, -62.95], [29.68, 108.44, -62.59], [66.02, 105.34, -60.16], [70.85, 116.66, -51.94], [78.36, 134.12, -39.19], [83.86, 148.75, -28.15], [82.33, 148.95, -28.34], [43.25, 152.06, -30.44], [-0.12, 153.19, -30.43], [-43.49, 152.06, -30.44], [-82.57, 148.95, -28.34]]);
 for(const sign of [-1,1]){
  pane('Front side '+sign,[[89.9, -89.8, -19.2], [90.4, -95.2, -19.7], [78.9, -69.6, -39.5], [66.2, -48.1, -55.6], [65.2, -45.1, -56.4], [65.1, 6.7, -58.2], [78.3, 1.6, -39.2], [89.3, -3.4, -18.4], [90.4, -6.4, -18.6], [90.4, -66.9, -18.6]].map(([x,y,z])=>[sign*x,y,z]));
  pane('Rear side '+sign,[[90.4, 8, -18.6], [90.4, 100, -18.6], [79, 96, -39], [68, 83, -56.8], [66, 17, -57.4], [78, 13, -39]].map(([x,y,z])=>[sign*x,y,z]));
 }
 return panes;
}

// Match the GLSL racing glass composition before fog and output encoding.
// Keep direct highlights separate from the adjustable environment reflection.
class RacingGlass extends MeshPhysicalNodeMaterial {
 setupLightingModel(builder){
  const model=localLighting(super.setupLightingModel(builder));
  model.finish=({context})=>{
   const {directSpecular,indirectSpecular}=context.reflectedLight;
   const spec=directSpecular.add(indirectSpecular.mul(this.reflection));
   context.outgoingLight.assign(diffuseColor.rgb.mul(this.tint).mul(.35).add(spec.div(diffuseColor.a.max(.015))));
  };
  return model;
 }
}

// Each pane owns its material; rival/LOD clones are initialized by the controller.
export function createGlassController(webgpu,environment){
 const settings={mode:'racing',reflect:2.5,tint:.16,rough:.04};
 const managed=new WeakMap();let roots=[];
 function make(){
  const {mode,reflect,rough}=settings,tint=mode==='tinted'?Math.max(.42,settings.tint):settings.tint;
  if(mode==='debug')return new (webgpu?MeshBasicNodeMaterial:T.MeshBasicMaterial)({color:0x00ffb0,side:T.DoubleSide});
  const physical=mode==='physical';
  const m=new (webgpu?(physical?MeshPhysicalNodeMaterial:RacingGlass):T.MeshPhysicalMaterial)({color:physical?0xffffff:0x9bb7b5,metalness:0,roughness:rough,ior:1.52,side:T.DoubleSide,forceSinglePass:true,envMap:environment(),envMapIntensity:physical?reflect:1,transparent:!physical,opacity:1,depthWrite:physical});
  if(physical){m.transmission=1;m.thickness=.006;m.attenuationColor.setHex(0x9bb7b5);m.attenuationDistance=.006/Math.max(.01,tint);m.color.setRGB(1-tint*.65,1-tint*.55,1-tint*.5);}
  else if(webgpu){
   m.reflection=uniform(reflect);m.tint=uniform(tint);
   const f=float(.042).add(float(.958).mul(float(1).sub(normalView.dot(positionView.negate().normalize()).abs().clamp(0,1)).pow(5)));
   m.opacityNode=f.mul(m.reflection).add(m.tint).clamp(.015,.96);
  }else{
   m.onBeforeCompile=sh=>{sh.uniforms.labGlassTint={value:tint};sh.uniforms.labGlassReflect={value:reflect};sh.fragmentShader='uniform float labGlassTint; uniform float labGlassReflect;\n'+sh.fragmentShader;sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>',`float f=0.042+0.958*pow(1.0-clamp(abs(dot(normal,normalize(vViewPosition))),0.0,1.0),5.0);
float a=clamp(labGlassTint+f*labGlassReflect,0.015,0.96);
vec3 spec=reflectedLight.directSpecular+reflectedLight.indirectSpecular*labGlassReflect;
outgoingLight=diffuseColor.rgb*labGlassTint*0.35+spec/max(a,0.015);
diffuseColor.a=a;
#include <opaque_fragment>`);};
   pixelMaterial(m);
   m.customProgramCacheKey=()=> 'lab-v10-racing-glass-native1';
  }
  m.name='V10 '+mode+' glass';return m;
 }
 function apply(){
  for(const root of roots)root.traverse(o=>{
   if(!o.isMesh||!o.userData.generatedGlass)return;
   o.visible=settings.mode!=='original';
   if(!o.visible)return;
   const old=managed.get(o);if(old)old.dispose();
   else if(o.material.name==='')o.material.dispose();
   o.material=make();managed.set(o,o.material);
  });
 }
 return {setRoots(list){roots=list;apply();},set(next){Object.assign(settings,next);apply();},settings};
}
