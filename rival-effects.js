import * as T from 'three';

// Both beam shaders fade to zero outside |2u - 1| < .14 + .74v.
// Each side is linear in UV space. Drop a triangle only when all three
// vertices lie beyond the same edge. Retain the original road samples.
export function createBeamGrid(nodeMaterials=false){
 const geometry=new T.PlaneGeometry(1,1,10,14);
 const {uv,position}=geometry.attributes,src=geometry.index.array,indices=[];
 const outside=(i,sign)=>sign*(2*uv.getX(i)-1)>.14001+.74*uv.getY(i);
 for(let i=0;i<src.length;i+=3){
  const triangle=src.subarray(i,i+3);
  if(triangle.every(j=>outside(j,1))||triangle.every(j=>outside(j,-1)))continue;
  indices.push(...triangle);
 }
 geometry.setIndex(indices);
 position.setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage);
 return {geometry,vertices:[...new Set(indices)]};
}

function glowTexture(){
 const canvas=document.createElement('canvas');
 canvas.width=canvas.height=64;
 const ctx=canvas.getContext('2d'),gradient=ctx.createRadialGradient(32,32,1,32,32,31);
 gradient.addColorStop(0,'rgba(255,255,255,.92)');
 gradient.addColorStop(.21,'rgba(255,255,255,.30)');
 gradient.addColorStop(1,'rgba(255,255,255,0)');
 ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64);
 return new T.CanvasTexture(canvas);
}

// Camera-facing quads share a single texture and draw. Keep the per-lamp
// alpha independent of RGB so fog and additive blending match SpriteMaterial.
export function createRivalGlows(scene,nodeMaterials=false){
 const lamps=[],center=new T.Vector3(),corner=new T.Vector3();
 const geometry=new T.BufferGeometry();
 const material=new T.MeshBasicMaterial({map:glowTexture(),vertexColors:true,
  transparent:true,depthWrite:false,blending:T.AdditiveBlending});
 const mesh=new T.Mesh(geometry,material);
 mesh.name='Rival glows';mesh.visible=false;mesh.frustumCulled=false;
 mesh.layers.set(2);scene.add(mesh);
 function register(root,lens){
  const result=[];
  for(const type of ['head','tail'])for(const p of lens?.[type]||[]){
   if(!p)continue;
   const head=type==='head',position=p.clone();
   position.z+=head?.045:-.045;
   const lamp={root,position,type,index:(head?0:2)+(p.x<0?0:1),
    size:head?.48:.40,color:new T.Color(head?0xffdfac:0xff2b13),opacity:.76};
   lamps.push(lamp);result.push(lamp);
  }
  return result;
 }
 function init(){
  const indices=[],uv=[];
  for(let i=0;i<lamps.length*4;i+=4){
   uv.push(0,0,1,0,1,1,0,1);
   indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  geometry.setIndex(indices);
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  for(const [name,size] of [['position',3],['color',4]]){
   const data=new Float32Array(lamps.length*4*size);
   geometry.setAttribute(name,new T.BufferAttribute(data,size).setUsage(nodeMaterials?T.StaticDrawUsage:T.DynamicDrawUsage));
  }
 }
 function update(camera){
  if(!lamps.length)return;
  if(geometry.attributes.position?.count!==lamps.length*4)init();
  const {uv,position,color}=geometry.attributes;
  let n=0;
  for(const lamp of lamps){
   const root=lamp.root;
   if(!root.visible||!lamp.opacity)continue;
   center.copy(lamp.position).applyQuaternion(root.quaternion).add(root.position);
   const {r,g,b}=lamp.color;
   for(let j=0;j<4;j++,n++){
    corner.set(uv.getX(j)-.5,uv.getY(j)-.5,0).multiplyScalar(lamp.size);
    corner.applyQuaternion(camera.quaternion).add(center);
    position.setXYZ(n,corner.x,corner.y,corner.z);
    color.setXYZW(n,r,g,b,lamp.opacity);
   }
  }
  mesh.visible=n>0;
  if(!n)return;
  geometry.setDrawRange(0,n/4*6);
  position.needsUpdate=color.needsUpdate=true;
 }
 return {register,update};
}
