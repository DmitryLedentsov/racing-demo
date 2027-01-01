// Fixed survey and scenery archive. No random numbers, placement or terrain
// synthesis in the reader. Offsets in stage.json point to finished tile data.
export const VALE_START=4,VALE_END=7684;
const count=15361,side=65,n=side*side;
export async function readVale(name){
 const url=new URL('./assets/vale/'+name,import.meta.url);url.searchParams.set('v',name.startsWith('road/')?'road-photo1':'repair4');
 const response=await fetch(url);
 if(!response.ok)throw Error('Missing Vale asset '+name);
 if(name.endsWith('.json'))return response.json();
 return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
export async function loadVale(includeRoadMasks=false){
 const [survey,index,scenery,roadMasks]=await Promise.all([readVale('survey.bin'),readVale('stage.json'),readVale('scenery.bin'),includeRoadMasks?readVale('road/road-masks.bin'):null]);
 return {survey,index,scenery,...(roadMasks?{roadMasks}:{})};
}
export function valeSurvey({survey,index,scenery}){
 if(survey.byteLength!==count*16+684*n*2||index&&index.version!==1)throw Error('Incorrect Vale data revision');
 const route=new Float32Array(survey,0,count*4),heights=new Int16Array(survey,count*16);
 function sample(z,k){
  const u=Math.min(count-1,Math.max(0,(z-4)*2)),i=Math.min(count-2,Math.floor(u)),f=u-i;
  return route[i*4+k]*(1-f)+route[i*4+k+4]*f;
 }
 const center=z=>sample(z,0),slope=z=>center(z+.5)-center(z-.5);
 const hasTile=(x,z)=>x>=-3&&x<=2&&z>=-3&&z<=110;
 function height(x,z){
  x=Math.max(-216,Math.min(215.9999,x));z=Math.max(-216,Math.min(7991.9999,z));
  const tx=Math.floor(x/72),tz=Math.floor(z/72);
  const u=(x-72*tx)/1.125,v=(z-72*tz)/1.125,i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;
  const k=((tz+3)*6+tx+3)*n+i*side+j;
  return (a+b<=1?heights[k]*(1-a-b)+heights[k+side]*a+heights[k+1]*b:
    heights[k+side+1]*(a+b-1)+heights[k+side]*(1-b)+heights[k+1]*(1-a))/800;
 }
 function profile(z){
  const x=center(z),inv=1/Math.hypot(1,slope(z));
  return {center:x,branch:x,invMain:inv,invBranch:inv,width:sample(z,2),branchWidth:0,elev:sample(z,1),feature:{branch:false,ramp:0}};
 }
 function roadInfo(x,z,p=profile(z)){
  const offset=(x-p.center)*p.invMain,distance=Math.abs(offset)-p.width;
  return {offset,distance,mainDistance:distance,branch:false,branchDistance:Infinity};
 }
 function spawnAt(z){
  z=z>=VALE_END||z<4?4:z;
  return {x:center(z),z,yaw:Math.atan(slope(z))};
 }
 function treeMatrices(tx,tz){
  if(!hasTile(tx,tz)||!scenery)return [];
  const spec=index.tiles[tx+','+tz];let offset=spec[0]+n*7+1;
  return Array.from({length:index.trees},(_,type)=>{const matrices=new Float32Array(scenery,offset,spec[type+1]);offset+=matrices.byteLength;return matrices;});
 }
 function tile(tx,tz,physicsOnly=false){
  if(!hasTile(tx,tz)||!scenery)throw RangeError('Outside stored Vale terrain');
  const spec=index.tiles[tx+','+tz];
  let at=spec[0];
  const take=(Type,size)=>{const a=new Type(scenery,at,size);at+=a.byteLength;return a;};
  const start=((tz+3)*6+tx+3)*n;
  const grid=Float32Array.from(heights.subarray(start,start+n),h=>h/800);
  const colors=take(Uint8Array,n*3),normals=take(Int8Array,n*3),ao=take(Uint8Array,n);
  at++;
  const lists=spec.slice(1,-3).map(size=>take(Float32Array,size));
  const rocks=take(Float32Array,spec.at(-3)*7),pebbles=take(Float32Array,spec.at(-2)*7);
  const props=[];
  for(let i=0;i<spec.at(-1);i++){
   const [x,y,z,half,rad]=take(Float32Array,5);props.push({x,y,z,half,rad});
  }
  if(physicsOnly)return {grid,props};
  const p=new Float32Array(n*3),uv=new Float32Array(n*2);
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
   const x=tx*72+i*1.125,z=tz*72+j*1.125,k=j*side+i;
   p[k*3]=x;p[k*3+1]=grid[i*side+j];p[k*3+2]=z;
   uv[k*2]=x/2.7;uv[k*2+1]=z/2.7;
  }
  const split=a=>Array.from({length:a.length/7},(_,i)=>a.subarray(i*7,i*7+7));
  return {grid,props,p,uv,bl:Float32Array.from(colors,v=>v/255),norm:Float32Array.from(normals,v=>v/127),
   shade:Float32Array.from(ao,v=>v/255),treeLists:lists.slice(0,index.trees),plantLists:lists.slice(index.trees),
   rocks:split(rocks),pebbles:split(pebbles),localLights:[],signs:[],logs:[],fences:[],posts:[],heads:[],barns:[],roofs:[],doors:[],windows:[],hay:[]};
 }
 return {fixed:true,finishZ:VALE_END,length:route.at(-1),distanceAt:z=>sample(z,3),hasTile,tile,treeMatrices,center,branch:center,slope,branchSlope:slope,
  edge:(x,z)=>(x-center(z))/Math.hypot(1,slope(z)),height,profile,roadInfo,spawnAt,spawn:spawnAt(4),period:7680,
  outside:(x,z)=>Math.abs(x)>115||z< -65||z>VALE_END+85};
}
