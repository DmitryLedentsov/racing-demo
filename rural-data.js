import {surfaces,resolveSurface,createSurfaceWeather} from './surface-physics.js';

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
export const TILE=72, SEG=64;
const PERIOD=205, ROAD=3.45;
export function seeded(n){let s=n|0;return ()=>{s=s+0x6d2b79f5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
function hash(n){return seeded(n*7919+9431)();}
function noise(x){const i=Math.floor(x),f=x-i;return mix(hash(i)*2-1,hash(i+1)*2-1,f*f*(3-2*f));}
function field(x,z){return Math.sin(x*.038+z*.017)*.44+Math.sin(z*.049-x*.021)*.33+Math.sin(x*.091+z*.065)*.23;}
export function makeTrack(){
 function center(z){return 21*Math.sin(z*.008)+11*Math.sin(z*.016+1.4)+7*noise(z/150);}
 function slope(z){return (center(z+.2)-center(z-.2))/.4;}
 // Branches are a deterministic chain of split/rejoin route pairs. Both paths
 // are continuous at segment boundaries and share the same junction elevation.
 function branch(z){const id=Math.floor((z-12)/PERIOD),t=(z-12-id*PERIOD)/PERIOD,sign=id%2===0?1:-1;const spread=(39+hash(id+81)*19)*Math.pow(Math.sin(Math.PI*t),2);return center(z)+sign*spread*(.91+.09*Math.sin(t*TAU+id));}
 function branchSlope(z){return (branch(z+.2)-branch(z-.2))/.4;}
 function edge(x,z){return (x-center(z))/Math.sqrt(1+slope(z)**2);}
 function branchEdge(x,z){return (x-branch(z))/Math.sqrt(1+branchSlope(z)**2);}
 function profile(z){return {center:center(z),branch:branch(z),invMain:1/Math.sqrt(1+slope(z)**2),invBranch:1/Math.sqrt(1+branchSlope(z)**2),width:ROAD+.42*Math.sin(z*.041)+.25*Math.sin(z*.015),branchWidth:2.65+.28*Math.sin(z*.027),elev:elevation(z),feature:feature(z)};}
 function roadInfo(x,z,p=profile(z)){const e=(x-p.center)*p.invMain,be=(x-p.branch)*p.invBranch,a=Math.abs(e)-p.width,b=Math.abs(be)-p.branchWidth;return {distance:Math.min(a,b),branch:b<a,offset:b<a?be:e};}
 function bump(z,c,w){const t=(z-c)/w;return Math.abs(t)<1?Math.pow(Math.cos(t*Math.PI*.5),2):0;}
 // Long hills and broad dips cross the route network. Local compact ramps
 // alternate between the two roads, allowing a smoother detour at the split.
 function elevation(z){const id=Math.floor(z/205),u=z-id*205;return 2.8*Math.sin(z*.006)+1.2*Math.sin(z*.019)+.55*Math.sin(z*.036)+(3.1+hash(id+113)*1.8)*bump(u,62,43)-(1.45+hash(id+19)*.9)*bump(u,174,25);}
 function feature(z){const id=Math.floor(z/205),u=z-id*205,c=130+hash(id+227)*9,t=u-c;const width=t<0?13:7.5;return {ramp:(1.25+hash(id+57)*.48)*bump(t,0,width),branch:id%2!==0};}
 function height(x,z,p=profile(z),ri=roadInfo(x,z,p)){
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
 const weather=createSurfaceWeather();
 function surface(x,z,speed=0,r=roadInfo(x,z)){return resolveSurface(r.distance<.6?(r.branch?surfaces.gravel:surfaces.dirt):surfaces.grass,weather.wetness,weather.override,speed);}
 // Preserve the dry-road feel of the original arcade while keeping weather optional.
 function arcadeSurface(x,z,speed=0,grassBoost=0){
  const r=roadInfo(x,z),base=r.distance<.6?(r.branch?surfaces.gravel:surfaces.dirt):surfaces.grass;
  const selected=surfaces[weather.override]??base;
  const surface=resolveSurface(base,weather.wetness,weather.override,speed);
  // Explicit dry dirt/gravel/grass overrides use the same calibration as
  // map surfaces. Ice, mud and other genuinely different surfaces stay distinct.
  const oldGrip=selected===surfaces.dirt?1:selected===surfaces.gravel?.91:selected===surfaces.grass?.70+.05*field(x,z)+grassBoost:selected.grip;
  return {...surface,grip:surface.grip+(oldGrip-selected.grip)*(1-weather.wetness)};
 }
 function spawnAt(z,x){const useBranch=Number.isFinite(x)&&Math.abs(branchEdge(x,z))<Math.abs(edge(x,z));return {x:useBranch?branch(z):center(z),z,yaw:Math.atan2(useBranch?branchSlope(z):slope(z),1)};}
 return {center,slope,branch,branchSlope,profile,feature,roadInfo,edge,height,surface,arcadeSurface,weather,spawnAt,spawn:spawnAt(4),period:PERIOD};
}

// Rapier uses column-major heights. Rendering uses row-major vertices.
// Both surfaces split each cell between the lower-left and upper-right corners.
export function* tileData(track,tx,tz,treeCount,plantCount,{physicsOnly=false}={}){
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
    p.set([x,y,z],k*3);uv.set([x/2.7,z/2.7],k*2);bl.set([1-smooth(-.32,1.12,noisy),ri.branch?.84:.19+.14*Math.sin(z*.08),smooth(-.4,.62,f)],k*3);
   }
   if((j+1)%2===0)yield;
  }
  if(!physicsOnly)for(let j=0;j<n;j++){for(let i=0;i<n;i++){const k=(j+1)*stride+i+1,dx=heights[k-1]-heights[k+1],dz=heights[k-stride]-heights[k+stride],dy=2*delta,len=Math.hypot(dx,dy,dz);norm.set([dx/len,dy/len,dz/len],(j*n+i)*3);}if(j%4===0)yield;}
  const treeLists=Array.from({length:treeCount},()=>[]),plantLists=Array.from({length:plantCount},()=>[]),rocks=[],logs=[],fences=[],posts=[],heads=[],barns=[],roofs=[],doors=[],windows=[],hay=[];
  const solid=(x,y,z,rad,h)=>{props.push({x,y:y+h*.5,z,half:h*.5,rad});};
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
  if(r()<.6){const z=z0+10+r()*(TILE-20),x=x0+10+r()*(TILE-20),a=r()*TAU;for(let i=0;i<6;i++){const px=x+Math.sin(a)*i*2.0,pz=z+Math.cos(a)*i*2.0;if(px>=x0+TILE-1||px<=x0+1||pz>=z0+TILE-1||pz<=z0+1||track.roadInfo(px,pz).distance<5)continue;const y=track.height(px,pz);posts.push([px,y+.53,pz,.14,1.06,.14,a]);solid(px,y,pz,.095,.85);if(i<5&&track.roadInfo(px+Math.sin(a)*2,pz+Math.cos(a)*2).distance>5){const x2=px+Math.sin(a)*2,z2=pz+Math.cos(a)*2,yy=(y+track.height(x2,z2))*.5;for(const h of [.37,.76])fences.push([(px+x2)*.5,yy+h,(pz+z2)*.5,.11,.14,2,a]);props.push({x:(px+x2)*.5,y:yy+.48,z:(pz+z2)*.5,box:[.07,.41,1],angle:a,friction:.55});}}}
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
 return {p,uv,bl,norm,grid,props,localLights,signs,treeLists,plantLists,
  rocks,logs,fences,posts,heads,barns,roofs,doors,windows,hay};
}
