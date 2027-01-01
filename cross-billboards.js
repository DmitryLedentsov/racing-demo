import * as T from 'three';
import {MeshBasicNodeMaterial,MeshLambertNodeMaterial} from 'three/webgpu';
import {billboardTexture} from './billboard-texture.js';

// Bake the most detailed loaded mesh from two orthogonal directions. The
// temporary renderer never touches the game's camera, render targets or light.
export function createCrossBillboardBaker(textures,nodeMaterials,{alpha=true,photoResolution=4096,maxTextureSize=Infinity}={}){
 let renderer;
 const photos=new Map();
 const Lambert=nodeMaterials?MeshLambertNodeMaterial:T.MeshLambertMaterial;
 const Basic=nodeMaterials?MeshBasicNodeMaterial:T.MeshBasicMaterial;
 function dispose(){
  if(renderer){renderer.dispose();renderer.forceContextLoss();renderer=null;}
 }
 function register(map,name,info){
  map.name='forest/cross/'+name;map.userData.crossPhoto=info;textures['cross/'+name]=map;return map;
 }
 function photo(source,name,alphaTest=.32){
  if(photos.has(source))return photos.get(source);
  const canvas=document.createElement('canvas'),image=source.image;
  canvas.width=image.width;canvas.height=image.height;
  const context=canvas.getContext('2d');
  if(!alpha){context.fillStyle='#667451';context.fillRect(0,0,canvas.width,canvas.height);}
  context.drawImage(image,0,0);
  const map=register(billboardTexture(canvas,alpha?alphaTest:0),name,{kind:'grass',resolution:Math.max(image.width,image.height),source:true});
  photos.set(source,map);return map;
 }
 function capture(parts,name,{crown=false,grass=false,background=0x656b59}={}){
  renderer??=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true,premultipliedAlpha:false});
  renderer.setPixelRatio(1);
  renderer.setClearColor(background,alpha?0:1);
  renderer.toneMapping=T.NoToneMapping;
  const scene=new T.Scene(),bounds=new T.Box3(),materials=[],sourceMaps=new Map();
  const kind=crown?'tree':grass?'grass':'rock';
  const requested=Math.max(1024,photoResolution/(crown?1:grass?4:2));
  let resolution=requested;
  function detailedMap(source){
   if(!source)return null;
   if(!sourceMaps.has(source)){
    const map=source.clone();map.anisotropy=renderer.capabilities.getMaxAnisotropy();map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;map.needsUpdate=true;
    sourceMaps.set(source,map);
   }
   return sourceMaps.get(source);
  }
  for(const {g,m} of parts){
   g.computeBoundingBox();bounds.union(g.boundingBox);
   for(const image of [m.map?.image,m.normalMap?.image])resolution=Math.max(resolution,image?.width??0,image?.height??0);
   const options={map:detailedMap(m.map),color:m.color,vertexColors:!!m.vertexColors,side:m.side,alphaTest:m.alphaTest,alphaToCoverage:!!m.alphaTest,toneMapped:false};
   const material=m.normalMap?new T.MeshStandardMaterial({...options,normalMap:detailedMap(m.normalMap),normalScale:m.normalScale,roughness:m.roughness,metalness:m.metalness}):new T.MeshLambertMaterial(options);
   materials.push(material);scene.add(new T.Mesh(g,material));
  }
  // Neutral illumination retains the diffuse texture and small normal-map
  // details. The world will light the cards later, so avoid double darkening.
  const light=new T.DirectionalLight(0xffffff,Math.PI*.28);light.position.set(-3,6,5);
  scene.add(new T.AmbientLight(0xffffff,Math.PI*.82),light);
  const size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3());
  const largest=Math.max(size.x,size.y,size.z,.001),maxSize=Math.min(maxTextureSize,renderer.capabilities.maxTextureSize);
  // The longest side is per view, while the GPU limit applies to the entire
  // rectangular atlas. Tall trees should not lose half their capture resolution.
  const horizontalLimit=(maxSize-18)*largest/Math.max(size.x+size.z,.001),verticalLimit=(maxSize-9)*largest/Math.max(size.y,.001);
  resolution=Math.floor(Math.min(resolution,horizontalLimit,verticalLimit));
  const height=Math.max(8,Math.ceil(resolution*size.y/largest))+8;
  const widths=[size.x,size.z].map(width=>Math.max(8,Math.ceil(resolution*width/largest))+8);
  const atlas=document.createElement('canvas');atlas.width=widths[0]+widths[1];atlas.height=height;
  const context=atlas.getContext('2d');
  const positions=[],uv=[],indices=[];
  let offset=0;
  try{
   for(let i=0;i<2;i++){
    const width=widths[i],horizontal=Math.max(i?size.z:size.x,.001)*width/(width-8),vertical=Math.max(size.y,.001)*height/(height-8);
    const camera=new T.OrthographicCamera(-horizontal/2,horizontal/2,vertical/2,-vertical/2,.01,largest*4+1);
    camera.position.copy(center);camera.position[i?'x':'z']+=largest*2+1;camera.lookAt(center);
    renderer.setSize(width,height,false);renderer.render(scene,camera);
    context.drawImage(renderer.domElement,offset,0);
    const x=horizontal/2,y=vertical/2,base=positions.length/3;
    for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
     const across=(2*u-1)*x,up=center.y+(2*v-1)*y;
     positions.push(...(i?[center.x,up,center.z-across]:[center.x+across,up,center.z]));
     uv.push((offset+.5+u*(width-1))/atlas.width,(.5+v*(height-1))/height);
    }
    indices.push(base,base+1,base+2,base,base+2,base+3);offset+=width;
   }
  }catch(error){dispose();throw error;}
  finally{for(const material of materials)material.dispose();for(const map of sourceMaps.values())map.dispose();}
  const map=register(billboardTexture(atlas,alpha?.3:0),name,{kind,resolution,requested,views:2});
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  const options={map,side:T.DoubleSide,alphaTest:alpha?.3:0};
  const m=new Lambert(options),unlit=new Basic(options);
  m.name=unlit.name='Cross billboard: '+name;
  for(const material of [m,unlit]){material.userData.depthPrepass=alpha?'cutout':'solid';material.userData.depthOccluder=true;material.userData.crossBillboard=true;}
  return {g,m,unlit,crown,sourceTriangles:4,crossBillboard:true};
 }
 return {capture,photo,dispose};
}
