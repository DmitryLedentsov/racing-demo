import {valeSurvey} from './vale-stage.js?v=vale2';
import {normalizeMap} from './map-catalog.js';
import {createAirflow} from './airflow.js';
import {valeSurfaceAt,valePuddle,valeSnowFraction,valePackedSnow,roadMaskData,sampleValeRoadMask} from './vale-surface-layout.js';
import {surfaces,weatherSurface,createSurfaceWeather,blendSurfaces} from './surface-physics.js?v=physics-audit1';

// Shared by the module worker and the incremental fallback. Keep this file
// independent of the DOM, import maps, Three and the physics WASM module.
const TAU=Math.PI*2;
const mix=(a,b,t)=>(1-t)*a+t*b;
function smooth(a,b,x){
 if(x<=a)return 0;
 if(x>=b)return 1;
 const t=(x-a)/(b-a);
 return t*t*(3-2*t);
}
export const TILE=72, SEG=64, PATCH=16;
const PERIOD=205, ROAD=3.45;
export function seeded(n){let s=n|0;return ()=>{s=s+0x6d2b79f5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
function hash(n){return seeded(n*7919+9431)();}
function noise(x){const i=Math.floor(x),f=x-i;return mix(hash(i)*2-1,hash(i+1)*2-1,f*f*(3-2*f));}
function field(x,z){return Math.sin(x*.038+z*.017)*.44+Math.sin(z*.049-x*.021)*.33+Math.sin(x*.091+z*.065)*.23;}
export function makeTrack(map='rural',archive=null){
 // 'forest' remains a source generator for the offline Vale authoring tool.
 // The public map catalog resolves every legacy map selection to Pinevale.
 const mapId=map==='forest'?'forest':normalizeMap(map),forest=mapId==='forest'||mapId==='vale';
 const fixed=mapId==='vale'?valeSurvey(archive):null,roadMasks=fixed?roadMaskData(archive?.roadMasks):null;
 function center(z){if(forest)return 24*Math.sin(z*.012)+12*Math.sin(z*.028+.5)+13*Math.sin(z*.004)+4*noise(z/150);return 21*Math.sin(z*.008)+11*Math.sin(z*.016+1.4)+7*noise(z/150);}
 function slope(z){return (center(z+.2)-center(z-.2))/.4;}
 // Branches are a deterministic chain of split/rejoin route pairs. Both paths
 // are continuous at segment boundaries and share the same junction elevation.
 function branch(z){const id=Math.floor((z-12)/PERIOD),t=(z-12-id*PERIOD)/PERIOD,sign=id%2===0?1:-1;const spread=(forest?26+hash(id+81)*12:39+hash(id+81)*19)*Math.pow(Math.sin(Math.PI*t),2);return center(z)+sign*spread*(.91+.09*Math.sin(t*TAU+id));}
 function branchSlope(z){return (branch(z+.2)-branch(z-.2))/.4;}
 function edge(x,z){return (x-center(z))/Math.sqrt(1+slope(z)**2);}
 function branchEdge(x,z){return (x-branch(z))/Math.sqrt(1+branchSlope(z)**2);}
 function profile(z){return {center:center(z),branch:branch(z),invMain:1/Math.sqrt(1+slope(z)**2),invBranch:1/Math.sqrt(1+branchSlope(z)**2),width:(forest?3.25:ROAD)+.42*Math.sin(z*.041)+.25*Math.sin(z*.015),branchWidth:(forest?2.45:2.65)+.28*Math.sin(z*.027),elev:elevation(z),feature:feature(z)};}
 function roadInfo(x,z,p=profile(z)){const e=(x-p.center)*p.invMain,be=(x-p.branch)*p.invBranch,a=Math.abs(e)-p.width,b=Math.abs(be)-p.branchWidth;return {distance:Math.min(a,b),branch:b<a,offset:b<a?be:e,mainDistance:a,branchDistance:b};}
 function bump(z,c,w){const t=(z-c)/w;return Math.abs(t)<1?Math.pow(Math.cos(t*Math.PI*.5),2):0;}
 // Long hills and broad dips cross the route network. Local compact ramps
 // alternate between the two roads, allowing a smoother detour at the split.
 function elevation(z){if(forest)return 5.2*Math.sin(z*.007)+2.4*Math.sin(z*.025)+3.6*Math.sin(z*.003);const id=Math.floor(z/205),u=z-id*205;return 2.8*Math.sin(z*.006)+1.2*Math.sin(z*.019)+.55*Math.sin(z*.036)+(3.1+hash(id+113)*1.8)*bump(u,62,43)-(1.45+hash(id+19)*.9)*bump(u,174,25);}
 function feature(z){if(forest)return {ramp:0,branch:false};const id=Math.floor(z/205),u=z-id*205,c=130+hash(id+227)*9,t=u-c;const width=t<0?13:7.5;return {ramp:(1.25+hash(id+57)*.48)*bump(t,0,width),branch:id%2!==0};}
 function height(x,z,p=profile(z),ri=roadInfo(x,z,p)){
  if(forest){
   const d=ri.distance,o=ri.offset, side=(x-p.center)*p.invMain;
   const rut=-.045*Math.exp(-Math.pow((Math.abs(o)-1.05)/.48,2));
   const road=p.elev+.027*Math.sin(z*.77+x*.35)+.022*Math.sin(z*1.25-x*.42)+.035*Math.sin(z*.23)+rut-.004*Math.min(Math.abs(o),4)**2;
   const rise=-Math.tanh(side/16)*(6.1+2.1*Math.sin(z*.019));
   const relief=rise+3.2*Math.sin(z*.031+x*.027)+2.6*Math.sin(z*.014-x*.064)+.85*Math.sin(x*.16+z*.13)+.18*Math.sin(x*.84+z*.79);
   return road+smooth(.65,12,d)*relief;
  }
  const g=smooth(.2,12,ri.distance);
  const rut=-.035*Math.exp(-Math.pow((Math.abs(ri.offset)-.91)/.45,2));
  const rough=.023*Math.sin(z*.87+x*.19)+.018*Math.sin(z*1.17-x*.31)+.025*Math.sin(z*.57+x*.52);
  const rampX=p.feature.branch?p.branch:p.center,localRamp=p.feature.ramp*Math.exp(-Math.pow((x-rampX)/5.5,4));
  const road=p.elev+localRamp+rough+.047*Math.sin(z*.44)+.040*Math.sin(z*.17)*Math.cos(ri.offset*.48)+.065*Math.sin(z*.11)+rut-.0035*Math.min(Math.abs(ri.offset),4)**2;
  if(!g)return road;
  const open=field(x,z);
  const hills=2.4*Math.sin(x*.033+z*.037)+2.1*Math.sin(z*.026-x*.038)+.55*Math.sin(x*.13+z*.105)+.42*open+.10*Math.sin(x*.74+z*.63)+.08*Math.sin(z*.97-x*.41)+2.5*Math.sin(x*.019+z*.024)*Math.sin(z*.017-x*.014)-2.4*Math.exp(-Math.pow((x-p.center-24*Math.sin(z*.011))/8.5,2))*Math.pow(Math.sin(z*.028),2);
  return road+g*hills;
 }
 const weather=createSurfaceWeather(),air=createAirflow();
 function surface(x,z,speed=0,r=fixed?fixed.roadInfo(x,z):roadInfo(x,z)){
  const sample=base=>weatherSurface(base,weather,x,z,speed);
  if(weather.override!=='auto'&&surfaces[weather.override])return sample(surfaces.dirt);
  // Use the same noisy transition as the ground shader instead of switching
  // the full grip/rolling resistance at a single invisible boundary.
  const noisy=r.distance+.14*Math.sin(x*2.7+z*1.9)+.12*Math.sin(z*3.1);
  const verge=smooth(-.32,1.12,noisy);
  if(verge===1)return sample(surfaces.grass);
  if(fixed){
   const types=valeSurfaceAt(z,r.offset),mask=roadMasks?sampleValeRoadMask(roadMasks,r.offset,z):null;
   const asphalt=(types.from==='asphalt'?1-types.mix:0)+(types.to==='asphalt'?types.mix:0);
   const local=mask?{pool:valePuddle(mask.puddle,Math.max(0,weather.cover)),snowFraction:valeSnowFraction(weather.cover,mask.wear),packed:valePackedSnow(mask.wear,asphalt)}:null;
   const roadSample=type=>weatherSurface(surfaces[type],weather,x,z,speed,local);
   const a=roadSample(types.from),road=types.mix===0?a:blendSurfaces(a,roadSample(types.to),types.mix);
   const surface=verge===0?road:blendSurfaces(road,sample(surfaces.grass),verge);
   if(weather.cover>.15&&surface.particle==='dust')surface.particle='mud';return surface;
  }
  if(forest){const road=sample(surfaces.gravel),surface=verge===0?road:blendSurfaces(road,sample(surfaces.grass),verge);if(weather.cover>.15&&surface.particle==='dust')surface.particle='mud';return surface;}
  const branchBlend=smooth(-1,1,r.mainDistance-r.branchDistance);
  const road=branchBlend===0?sample(surfaces.dirt):branchBlend===1?sample(surfaces.gravel):blendSurfaces(sample(surfaces.dirt),sample(surfaces.gravel),branchBlend);
  return verge===0?road:blendSurfaces(road,sample(surfaces.grass),verge);
 }
 function spawnAt(z,x){const useBranch=Number.isFinite(x)&&Math.abs(branchEdge(x,z))<Math.abs(edge(x,z));return {x:useBranch?branch(z):center(z),z,yaw:Math.atan2(useBranch?branchSlope(z):slope(z),1)};}
 return {mapId,center,slope,branch,branchSlope,profile,feature,roadInfo,edge,height,surface,weather,air,roadMasks,spawnAt,spawn:spawnAt(4),period:PERIOD,...fixed};
}

// One stateless candidate per global 6m cell; physics and render use the
// same placement, and neighbouring chunks can sample the same canopy.
function forestTreeAt(track,gx,gz,treeCount){
 const r=seeded(gx*73856093^gz*19349663^9287);
 const x=(gx+.5)*6+(r()-.5)*3.1,z=(gz+.5)*6+(r()-.5)*3.1;
 const d=track.roadInfo(x,z).distance,choice=r(),type=treeCount<5?Math.min(treeCount-1,Math.floor(choice*treeCount)):(choice<.57?3+Math.floor(r()*2):Math.floor(r()*3)),fir=type>=3;
 const size=fir?13+r()*8:16+r()*8,chance=(.79+.17*smooth(-.5,.7,field(x,z)))*(1-.73*smooth(9,43,d)),yaw=r()*TAU,wide=.88+r()*.24;
 if(d<(fir?3.9:1.75)||r()>chance)return null;
 return {x,z,type,fir,size,yaw,wide};
}
function* forestShade(track,tx,tz,treeCount){
 const n=SEG+1,delta=TILE/SEG,x0=tx*TILE,z0=tz*TILE,shade=new Float32Array(n*n).fill(1);
 // Include the two-cell halo: every shared boundary vertex receives exactly
 // the same ordered set of world-space shadow stamps, with no texture pass.
 for(let gz=tz*12-2;gz<(tz+1)*12+2;gz++){for(let gx=tx*12-2;gx<(tx+1)*12+2;gx++){
  const t=forestTreeAt(track,gx,gz,treeCount);if(!t)continue;
  const radius=t.fir?3.7+t.size*.12:2.9+t.size*.11;
  const x=t.x,z=t.z;
  const i0=Math.max(0,Math.ceil((x-radius-x0)/delta)),i1=Math.min(SEG,Math.floor((x+radius-x0)/delta)),j0=Math.max(0,Math.ceil((z-radius-z0)/delta)),j1=Math.min(SEG,Math.floor((z+radius-z0)/delta));
  for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
   const dx=x0+i*delta-x,dz=z0+j*delta-z,dist=Math.hypot(dx,dz)/radius;
   if(dist<1){const a=(1-dist*dist)**2;const core=(1-smooth(.5,2.1,Math.hypot(x0+i*delta-t.x,z0+j*delta-t.z)));
    shade[j*n+i]*=1-.39*a-.53*core;}
  }
 }
 if(gz%2===0)yield;
 }
 for(let i=0;i<shade.length;i++)shade[i]=Math.max(.18,shade[i]);return shade;
}

// Rapier uses column-major heights. Rendering uses row-major vertices.
// Both surfaces split each cell between the lower-left and upper-right corners.
export function* tileData(track,tx,tz,treeCount,plantCount,{physicsOnly=false}={}){
 if(track.fixed)return track.tile(tx,tz,physicsOnly);
 const r=seeded(tx*73856093^tz*19349663^867);
 const props=[],localLights=[],signs=[];
 const grid=new Float32Array((SEG+1)**2);
  // Sample an expanded grid once. Reuse road profiles across rows and use the
  // same neighbouring samples for normals, including the tile boundaries.
  const n=SEG+1,stride=n+2,delta=TILE/SEG,x0=tx*TILE,z0=tz*TILE;
  const heights=physicsOnly?null:new Float32Array(stride*stride),p=physicsOnly?null:new Float32Array(n*n*3),uv=physicsOnly?null:new Float32Array(n*n*2),bl=physicsOnly?null:new Float32Array(n*n*3),norm=physicsOnly?null:new Float32Array(n*n*3);
  for(let j=physicsOnly?0:-1;j<=SEG+(physicsOnly?0:1);j++){const z=z0+j*delta,pr=track.profile(z);
   for(let i=physicsOnly?0:-1;i<=SEG+(physicsOnly?0:1);i++){const x=x0+i*delta,ri=track.roadInfo(x,z,pr),y=track.height(x,z,pr,ri);if(heights)heights[(j+1)*stride+i+1]=y;
    if(i<0||j<0||i>SEG||j>SEG)continue;
    grid[i*n+j]=y;if(physicsOnly)continue;
    const k=j*n+i,f=field(x,z),noisy=ri.distance+.14*Math.sin(x*2.7+z*1.9)+.12*Math.sin(z*3.1);
    p.set([x,y,z],k*3);uv.set([x/2.7,z/2.7],k*2);if(track.mapId==='forest'){
     const rut=Math.exp(-Math.pow((Math.abs(ri.offset)-1.02)/.64,2));
     const mud=smooth(.05,.94,.13+rut*.62+.24*Math.sin(z*.14+x*.17)+.18*Math.sin(z*.055));
     const bank=smooth(2,7,ri.distance)*( .22+.46*smooth(-.25,.6,f)) + (1-smooth(.4,4.2,ri.distance))*.85;
     bl.set([1-smooth(-.32,1.12,noisy),mud,Math.min(1,bank)],k*3);
    }else bl.set([1-smooth(-.32,1.12,noisy),ri.branch?.84:.19+.14*Math.sin(z*.08),smooth(-.4,.62,f)],k*3);
   }
   if((j+1)%2===0)yield;
  }
  if(!physicsOnly)for(let j=0;j<n;j++){for(let i=0;i<n;i++){const k=(j+1)*stride+i+1,dx=heights[k-1]-heights[k+1],dz=heights[k-stride]-heights[k+stride],dy=2*delta,len=Math.hypot(dx,dy,dz);norm.set([dx/len,dy/len,dz/len],(j*n+i)*3);}if(j%4===0)yield;}
  const treeLists=Array.from({length:treeCount},()=>[]),plantLists=Array.from({length:plantCount},()=>[]),rocks=[],pebbles=[],logs=[],fences=[],posts=[],heads=[],barns=[],roofs=[],doors=[],windows=[],hay=[];
  const solid=(x,y,z,rad,h)=>{props.push({x,y:y+h*.5,z,half:h*.5,rad});};
  if(track.mapId==='forest'){
   // Tile-local interpolation is identical to the Rapier heightfield. Every
   // model and collider shares the same position, including on steep banks.
   function ground(x,z){
    const u=Math.min(SEG,Math.max(0,(x-x0)/delta)),v=Math.min(SEG,Math.max(0,(z-z0)/delta)),i=Math.min(SEG-1,Math.max(0,Math.floor(u))),j=Math.min(SEG-1,Math.max(0,Math.floor(v)));
    const a=u-i,b=v-j,idx=i*n+j,A=grid[idx],B=grid[idx+n],C=grid[idx+1],D=grid[idx+n+1];
    return a+b<=1?A*(1-a-b)+B*a+C*b:D*(a+b-1)+B*(1-b)+C*(1-a);
   }
   // Grid jitter cannot overlap a neighbouring tile's tree at its boundary.
   // Preserve the main road, alternate route and collision-free verge.
   for(let j=0;j<12;j++){for(let i=0;i<12;i++){
    const t=forestTreeAt(track,tx*12+i,tz*12+j,treeCount);if(!t)continue;
    const {x,z,type,fir,size:s,yaw,wide}=t;
    // The authored root flare is wider than its pivot. Sample its footprint
    // and bury the downhill roots, instead of leaving them suspended.
    const rad=s*(fir?.034:.056);
    let y=ground(x,z);
    for(let k=0;k<8;k++){const a=k*TAU/8;y=Math.min(y,ground(x+rad*Math.cos(a),z+rad*Math.sin(a)));}
    y-=.10;
    treeLists[type].push([x,y,z,s*wide,s,s,yaw]);
    solid(x,y,z,.16+s*.011,s*.75);
   }yield;}
   // Scatter individual rocks, with larger exposed outcrops on the high bank.
   for(let i=0;i<118;i++){
    const x=x0+1+r()*(TILE-2),z=z0+1+r()*(TILE-2),d=track.roadInfo(x,z).distance;
    const bank=x<track.center(z),s=d<18&&bank?.65+r()*2.9:.32+r()*1.25,a=r()*TAU;
    if(d<.6+s*.55||r()>(d<15?.88:.26))continue;
    const y=Math.min(ground(x,z),ground(x+s*.34,z),ground(x-s*.34,z),ground(x,z+s*.34),ground(x,z-s*.34))-.025;
    rocks.push([x,y,z,s,s,s,a]);if(s>1.05)solid(x,y,z,s*.36,s*.48);
    if(i%15===0)yield;
   }
   // Ferns and small grass clumps only; no farmland props on this map.
   // A reduced density off the shoulder saves fill rate in the forest.
   if(!physicsOnly)for(let i=0;i<490;i++){
    const x=x0+r()*TILE,z=z0+r()*TILE,d=track.roadInfo(x,z).distance,type=Math.floor(r()*plantCount),s=.68+r()*.9,a=r()*TAU;
    const patch=smooth(-.23,.42,field(x*2.7,z*2.7));
    if(d<.40||r()>(d<9?.57+.39*patch:(.08+.36*patch)*(1-.78*smooth(11,35,d))))continue;
    if(!physicsOnly)plantLists[type].push([x,ground(x,z)-.025,z,s,s,s,a]);
    if(i%30===0)yield;
   }
   if(!physicsOnly)for(let i=0;i<460;i++){
    const z=z0+r()*TILE,pr=track.profile(z);
    const branch=Math.abs(pr.branch-pr.center)>9&&r()<.38;
    const x=(branch?pr.branch:pr.center)+(r()<.5?-1:1)*((branch?pr.branchWidth:pr.width)+.65+r()*5.1)/(branch?pr.invBranch:pr.invMain);
    const d=track.roadInfo(x,z,pr).distance,pick=r(),type=plantCount>=7&&pick>.29?4+Math.min(2,Math.floor((pick-.29)/.71*3)):Math.min(plantCount-1,Math.floor(pick*(plantCount>=7?4/.29:plantCount))),s=.58+r()*.70,a=r()*TAU;
    if(x>=x0&&x<x0+TILE&&d>.45&&d<6.0)plantLists[type].push([x,ground(x,z)-.025,z,s,s,s,a]);
    if(i%30===0)yield;
   }
   if(!physicsOnly){
    // Authored small rock meshes in the shoulder and outside the wheel tracks.
    // These are visual aggregate, not new obstacles in the physics simulation.
    const rr=seeded(tx*83492791^tz*2971215073^41973);
    for(let i=0;i<190;i++){
     const z=z0+rr()*TILE,pr=track.profile(z),branch=Math.abs(pr.branch-pr.center)>9&&rr()<.38;
     const x=(branch?pr.branch:pr.center)+(rr()<.5?-1:1)*((branch?pr.branchWidth:pr.width)-.38+rr()*4.6)/(branch?pr.invBranch:pr.invMain);
     const s=.11+rr()*.24,ri=track.roadInfo(x,z,pr);
     if(x>=x0&&x<x0+TILE&&ri.distance>-.55&&ri.distance<4.3){
      const y=ground(x,z)-s*.10;pebbles.push([x,y,z,s,s*(.42+.3*rr()),s,rr()*TAU]);
     }
    }
   }
  }else{
  // A repeated but non-uniform sequence of roadside scenes, groves and open pasture.
  // Candidate locations are deterministic in each tile; minimum spacing avoids
  // a thicket of overlapping trunks. Roads remain clear on either branch.
  const occupied=[];
  function treeAt(x,z,s){if(x<x0||x>=x0+TILE||z<z0||z>=z0+TILE||track.roadInfo(x,z).distance<2.7||occupied.some(p=>(p[0]-x)**2+(p[1]-z)**2<8))return;const y=track.height(x,z),type=Math.floor(r()*treeCount);treeLists[type].push([x,y-.08,z,s*(.88+r()*.24),s,s,r()*TAU]);occupied.push([x,z]);solid(x,y,z,.16+s*.018,s*.8);}
  for(let i=0;i<145;i++){if(i%18===0)yield;const x=x0+r()*TILE,z=z0+r()*TILE,ri=track.roadInfo(x,z),f=field(x,z);if(ri.distance<2.7)continue;
   if(r()<.07){const y=track.height(x,z),s=.35+r()*.72;rocks.push([x,y,z,s,s,s,r()*TAU]);if(s>.73)solid(x,y,z,s*.43,s*.60);continue;}
   const grove=smooth(-.04,.65,f)*.75,verge=ri.distance<14?.36*(.65+.35*Math.sin(z*.065)**2):0;
   if(r()<Math.max(grove,verge))treeAt(x,z,5.6+r()*7.8);
  }
  // Strong silhouette clusters at irregular positions beside the road.
  for(let id=Math.floor(z0/42)-1;id<=Math.ceil((z0+TILE)/42);id++){const rr=seeded(id*1583+31),z=id*42+12+rr()*14,side=rr()>.5?1:-1,c=track.center(z)+side*(12+rr()*9);for(let n=0;n<11;n++){const a=rr()*TAU,rad=rr()*10;treeAt(c+Math.cos(a)*rad,z+Math.sin(a)*rad,5+rr()*7);}}
  for(let i=0;i<1170;i++){if(i%24===0)yield;const x=x0+r()*TILE,z=z0+r()*TILE,d=track.roadInfo(x,z).distance,f=field(x,z),patch=.5+.5*Math.sin(x*.36+z*.21)*Math.sin(z*.29-x*.22);if(d<.40||r()>(d<7?.98:.32+.34*f+.25*patch))continue;
   let type=Math.floor(r()*7);if(r()<.19)type=7+Math.floor(r()*4);if(d<1.6&&type===8)type=1;
   const s=.8+r()*.95,a=r()*TAU;if(!physicsOnly){const y=track.height(x,z);plantLists[type].push([x,y-.04,z,s,s*(d<2?.68:1),s,a]);}
  }
  if(r()<.42){const x=x0+10+r()*(TILE-20),z=z0+10+r()*(TILE-20),d=track.roadInfo(x,z).distance;if(d>8){const y=track.height(x,z),s=.8+r()*.7;logs.push([x,y,z,s,s,s,r()*TAU]);}}
  yield;
  // Short farm fences form obstacles with deliberate openings, not corridor walls.
  if(r()<.6){const z=z0+10+r()*(TILE-20),x=x0+10+r()*(TILE-20),a=r()*TAU;for(let i=0;i<6;i++){const px=x+Math.sin(a)*i*2.0,pz=z+Math.cos(a)*i*2.0;if(px>=x0+TILE-1||px<=x0+1||pz>=z0+TILE-1||pz<=z0+1||track.roadInfo(px,pz).distance<5)continue;const y=track.height(px,pz);posts.push([px,y+.53,pz,.14,1.06,.14,a]);solid(px,y,pz,.095,.85);if(i<5&&track.roadInfo(px+Math.sin(a)*2,pz+Math.cos(a)*2).distance>5){const x2=px+Math.sin(a)*2,z2=pz+Math.cos(a)*2,yy=(y+track.height(x2,z2))*.5;for(const h of [.37,.76]){fences.push([(px+x2)*.5,yy+h,(pz+z2)*.5,.11,.14,2,a]);props.push({x:(px+x2)*.5,y:yy+h,z:(pz+z2)*.5,box:[.055,.07,1],angle:a,friction:.55});}}}}
  yield;
  // Farmstead landmarks: timber outbuilding, pitched roof, lit window,
  // hay bales and a short fence. One side stays open for cross-country shortcuts.
  for(let id=Math.floor((z0-38)/116)-1;id<=Math.ceil((z0+TILE-38)/116);id++){
   const z=id*116+38,side=id%2===0?-1:1,x=track.center(z)+side*(18+hash(id+42)*5);
   if(x<x0+3||x>=x0+TILE-3||z<z0+3||z>=z0+TILE-3||track.roadInfo(x,z).distance<8)continue;
   const y=track.height(x,z),w=5.1,l=7.1,h=2.6;
   barns.push([x,y+h*.5,z,w,h,l,0]);doors.push([x,y+1.05,z-l*.5-.035,1.65,2.1,.07,0]);windows.push([x+1.62,y+1.68,z-l*.5-.045,.69,.70,.08,0]);
   // Roof pieces share a mesh and use a local pitched X/Y cross-section.
   for(const side of [-1,1])roofs.push([x+side*1.37,y+h+.57,z,l+.7,-side*.39]);
   props.push({x,y:y+h*.5,z,box:[w*.5,h*.5,l*.5],friction:.65});
   localLights.push({x:x+1.65,y:y+2.2,z:z-l*.5-1});
   for(let j=0;j<4;j++){const hx=x+side*(4+j*1.75),hz=z+3+(j%2)*2,hy=track.height(hx,hz);if(track.roadInfo(hx,hz).distance>4){hay.push([hx,hy+.65,hz,1,1,1,r()*TAU]);solid(hx,hy,hz,.65,1.25);}}
   for(let j=0;j<7;j++){const px=x-side*4,pz=z-6+j*1.8,py=track.height(px,pz);if(track.roadInfo(px,pz).distance<2)continue;posts.push([px,py+.53,pz,.14,1.06,.14,0]);solid(px,py,pz,.09,.9);if(j<6&&j!==3)for(const h of [.37,.76])fences.push([px,py+h,pz+.9,.12,.13,1.8,0]);}
  }
  yield;
  // Utility poles stand intermittently at the verge, creating depth and scale.
  for(let id=Math.floor(z0/27)-1;id<=Math.ceil((z0+TILE)/27);id++){const z=id*27+9,x=track.center(z)-8.5;if(x<x0||x>=x0+TILE||z<z0||z>=z0+TILE||track.roadInfo(x,z).distance<2)continue;const y=track.height(x,z);posts.push([x,y+2.8,z,.18,5.6,.18,0],[x,y+5.25,z,1.65,.12,.13,0]);solid(x,y,z,.12,5.6);}
  // Sign and a warm lamp at the approach to each split.
  for(let id=Math.floor((z0-12)/PERIOD)-1;id<=Math.ceil((z0+TILE-12)/PERIOD);id++){const z=12+id*PERIOD+25,side=id%2===0?1:-1,x=track.center(z)-side*5.1;if(x<x0||x>=x0+TILE||z<z0||z>=z0+TILE)continue;signs.push([x,z,side]);const y=track.height(x,z);posts.push([x-1.1,y+2.55,z,.15,5.1,.15,0]);heads.push([x-1.1,y+5.14,z,.31,.22,.35,0]);localLights.push({x:x-1.1,y:y+5,z});}

 } // original rural map placements
 if(physicsOnly)return {grid,props};
 // Transfer vegetation as ready-to-copy, column-major instance matrices.
 // Each placement has translation, yaw about Y and three scale factors.
 for(const lists of [treeLists,plantLists]){
  for(let i=0;i<lists.length;i++){
   const list=lists[i],matrices=new Float32Array(list.length*16);
   let k=0;
   for(const [x,y,z,sx,sy,sz,a] of list){
    const c=Math.cos(a),s=Math.sin(a);
    matrices[k]=c*sx;matrices[k+2]=-s*sx;matrices[k+5]=sy;
    matrices[k+8]=s*sz;matrices[k+10]=c*sz;
    matrices[k+12]=x;matrices[k+13]=y;matrices[k+14]=z;matrices[k+15]=1;
    k+=16;
   }
   lists[i]=matrices;
   yield;
  }
 }
 const shade=track.mapId==='forest'?yield* forestShade(track,tx,tz,treeCount):null;
 return {p,uv,bl,norm,grid,props,...(shade?{shade}:{}),localLights,signs,treeLists,plantLists,
  rocks,pebbles,logs,fences,posts,heads,barns,roofs,doors,windows,hay};
}
