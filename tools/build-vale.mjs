// Offline authoring tool. Run from repository root with Node 20+.
// Control points are survey stations in metres, not a runtime seed.
import {makeTrack,tileData,TILE,SEG} from '../rural-data.js';
import {writeFileSync,readFileSync,mkdirSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
const work=process.argv[2]||'.vale-build';
mkdirSync(work,{recursive:true});
const root='assets/vale/',manifest=JSON.parse(readFileSync('assets/forest/models.json'));
const east=[
 // Pine gate, campground straight, crossing the ridge
 0,7,43,35,-14,-42,-23,34,51,14,
 -28,-16,15,-9,-58,-67,-28,28,5,-45,
 // West cut, rolling s-bends, long climb
 -54,-6,9,-19,8,66,74,36,19,55,
 28,-31,-50,-12,43,24,-24,-48,-32,25,
 // Saddle, long open descent, east shelf
 55,42,3,-46,-22,35,67,60,28,10,
 33,4,-43,-68,-35,16,24,-11,-4,52,
 // Creek valley, double left, run to the mill
 62,17,-44,-57,-26,20,5,-52,-75,-43,
 18,34,-8,-24,24,57,18,-19,-12,0,0
];
const altitude=[1,3,11,7,-4,-7,-2,7,12,6,0,-6,0,8,5,-5,-9,-3,9,16,19,15,8,2,-7,-12,-9,1,7,0,-8,-11,-4,5,14,9,2,7,10,5,3];
const bank=[1,1,.6,-.8,-1,-.3,1,.5,-1,-1,.3,1,1,.2,-1,-.4,1];
const width=[4.65,3.8,3.45,3.5,4.0,3.6,3.55,3.4,3.65,4.1,3.55,3.35,3.65,4,3.45,3.7,4.65];
function curve(a,u){
 const at=k=>a[Math.min(a.length-1,Math.max(0,k))],i=Math.floor(u),t=u-i;
 const l=at(i-1),x=at(i),y=at(i+1),r=at(i+2);
 return x+t*.5*(y-l+t*(2*l-5*x+4*y-r+t*(3*(x-y)+r-l)));
}
const route=[],track=makeTrack('forest');
const center=z=>curve(east,(z-4)/96),grade=z=>curve(altitude,(z-4)/192),slope=z=>center(z+.5)-center(z-.5);
let distance=0;
for(let i=0;i<=15360;i++){
 const z=4+i*.5;
 if(i)distance+=Math.hypot(.5,center(z)-center(z-.5),grade(z)-grade(z-.5));
 route.push(center(z),grade(z),curve(width,i/960),distance);
}
console.log('Route length',distance);
function profile(z){
 const x=center(z),inv=1/Math.hypot(1,slope(z));
 return {center:x,branch:x,invMain:inv,invBranch:inv,width:curve(width,(z-4)/480),branchWidth:0,elev:grade(z),bank:curve(bank,(z-4)/480)};
}
function roadInfo(x,z,p=profile(z)){
 const offset=(x-p.center)*p.invMain,distance=Math.abs(offset)-p.width;
 return {offset,distance,mainDistance:distance,branch:false,branchDistance:Infinity};
}
function height(x,z,p=profile(z),ri=roadInfo(x,z,p)){
 const {offset:o,distance:d}=ri;
 const rut=-.039*Math.exp(-(((Math.abs(o)-1.05)/.49)**2));
 const gravel=p.elev+.023*Math.sin(z*.77+x*.35)+.017*Math.sin(z*1.25-x*.42)+.031*Math.sin(z*.23)+rut-.004*Math.min(Math.abs(o),4)**2;
 const rise=-Math.tanh(o/17)*p.bank*(6.1+2.1*Math.sin(z*.019));
 const relief=rise+3.1*Math.sin(z*.031+x*.027)+2.5*Math.sin(z*.014-x*.064)+.78*Math.sin(x*.16+z*.13)+.15*Math.sin(x*.84+z*.79);
 const t=Math.max(0,Math.min(1,(d-.8)/12));
 return Math.round((gravel+t*t*(3-2*t)*relief)*800)/800;
}
Object.assign(track,{center,profile,roadInfo,height});
const parts=[],heights=[],instances=[],modelInfo=[];
let offset=0;
function append(a){parts.push(Buffer.from(a.buffer,a.byteOffset,a.byteLength));offset+=a.byteLength;}
const trees=manifest.trees.length,plants=manifest.fern.length+3;
const segment=(tx,tz)=>{
 const it=tileData(track,tx,tz,trees,plants);let step;do{step=it.next();}while(!step.done);return step.value;
};
for(const [id,parts] of [...manifest.trees.map(t=>t.levels[1]),...manifest.rocksMobile].entries()){
 for(const p of parts)modelInfo.push([id,p.vOffset,p.vertices,p.iOffset,p.indices,p.material.endsWith('_foliage')?p.material==='pine_foliage'?1:2:0]);
}
const index={version:1,length:distance,tiles:{},trees,plants};
for(let tz=-3;tz<=110;tz++)for(let tx=-3;tx<=2;tx++){
 const {grid,bl,norm,shade,props,treeLists,plantLists,rocks,pebbles}=segment(tx,tz);
 heights.push(Buffer.from(Int16Array.from(grid,h=>Math.round(h*800)).buffer));
 const lists=[...treeLists,...plantLists];
 const sizes=lists.map(l=>l.length);
 index.tiles[tx+','+tz]=[offset,...sizes,rocks.length,pebbles.length,props.length];
 append(Uint8Array.from(bl,x=>Math.round(x*255)));
 append(Int8Array.from(norm,x=>Math.round(x*127)));
 append(Uint8Array.from(shade,x=>Math.round(x*255)));
 append(new Uint8Array(1)); // align float streams
 for(const [type,l] of lists.entries()){
  append(l);
  if(type<trees)for(let k=0;k<l.length;k+=16)instances.push(type,...l.subarray(k,k+16));
 }
 const m=new Float32Array(16);
 for(const [i,[x,y,z,sx,sy,sz,a]] of rocks.entries()){
  m.set([Math.cos(a)*sx,0,-Math.sin(a)*sx,0,0,sy,0,0,Math.sin(a)*sz,0,Math.cos(a)*sz,0,x,y,z,1]);
  instances.push(trees+i%manifest.rocksMobile.length,...m);
 }
 append(Float32Array.from(rocks.flat()));append(Float32Array.from(pebbles.flat()));
 append(Float32Array.from(props.flatMap(p=>[p.x,p.y,p.z,p.half,p.rad])));
}
const core=Buffer.concat([Buffer.from(Float32Array.from(route).buffer),...heights]);
writeFileSync(root+'stage.json',JSON.stringify(index));
writeFileSync(root+'survey.bin',gzipSync(core));
writeFileSync(root+'scenery.bin',gzipSync(Buffer.concat(parts)));
writeFileSync(work+'/grid',core);
writeFileSync(work+'/instances',Buffer.from(Float32Array.from(instances).buffer));
writeFileSync(work+'/models',modelInfo.map(a=>a.join(' ')).join('\n'));
