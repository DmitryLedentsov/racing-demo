// Take support points from the FINAL transformed body vertices (before visual
// denting). Wheels/axles are not part of this chassis shape. This compact
// conservative convex envelope never fills the empty rectangular bumper
// corners of the old hard-coded box. Rapier computes its convex faces once.
const BINS=10,DIRS=[[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1],[-2,-1],[2,-1],[-2,1],[2,1]];
const excluded=/(?:mirror|antenna|aerial|wiper|exhaust|muffler|brake[_ -]?(?:disc|caliper)|steering[_ -]?wheel)/i;
export function deriveChassisHull(meshes,wheelBottom){
 const all=meshes.filter(m=>m.geometry?.attributes?.position?.count>2&&!m.userData?.generatedGlass);
 let body=all.filter(m=>!excluded.test(m.name||''));
 if(!body.length)body=all;
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const m of body){
  const a=m.geometry.attributes.position;
  for(let i=0;i<a.count;i++){const p=[a.getX(i),a.getY(i),a.getZ(i)];if(!p.every(Number.isFinite))continue;
   for(let j=0;j<3;j++){min[j]=Math.min(min[j],p[j]);max[j]=Math.max(max[j],p[j]);}
  }
 }
 if(!min.every(Number.isFinite)||max.some((v,i)=>v-min[i]<.08))return null;
 const floor=Math.min(max[1]-.12,Math.max(min[1],wheelBottom+.075));
 const bins=Array.from({length:BINS},()=>Array.from({length:DIRS.length*2},()=>({score:-Infinity,p:null})));
 for(const m of body){
  const a=m.geometry.attributes.position;
  for(let i=0;i<a.count;i++){
   const x=a.getX(i),y=Math.max(floor,a.getY(i)),z=a.getZ(i);
   if(!Number.isFinite(x+y+z))continue;
   const b=bins[Math.min(BINS-1,Math.max(0,Math.floor((z-min[2])/(max[2]-min[2])*BINS)))];
   for(let k=0;k<DIRS.length;k++){
    const [dx,dy]=DIRS[k],score=dx*x+dy*y;
    // Keep front/back support of every slice, not just its midpoint.
    for(let n=0;n<2;n++){const q=b[k*2+n],v=score+(n?1:-1)*z*.18;
     if(v>q.score){q.score=v;q.p=[x,y,z];}
    }
   }
  }
 }
 const unique=new Map();
 for(const b of bins)for(const e of b)if(e.p)unique.set(e.p.map(v=>Math.round(v*10000)).join(','),e.p);
 const points=[...unique.values()].flat();
 return points.length>=12?points:null;
}
export function hullBounds(points){
 if(!Array.isArray(points)||points.length<12||points.length%3||points.length>1200||!points.every(Number.isFinite))return null;
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(let i=0;i<points.length;i+=3)for(let k=0;k<3;k++){min[k]=Math.min(min[k],points[i+k]);max[k]=Math.max(max[k],points[i+k]);}
 const half=max.map((v,k)=>(v-min[k])*.5),center=max.map((v,k)=>(v+min[k])*.5);
 if(half.some(v=>v<.04||v>5))return null;
 return {min,max,half,center};
}
export function crushedHull(points,original,bounds){
 // Affine face compression keeps the hull convex; unlike rebuilding a large
 // triangle soup on impact, cost is bounded by the imported support points.
 const out=new Float32Array(points.length);
 for(let i=0;i<points.length;i+=3)for(let k=0;k<3;k++){
  const t=(points[i+k]-original.min[k])/(2*original.half[k]);
  out[i+k]=original.center[k]+bounds.min[k]+t*(bounds.max[k]-bounds.min[k]);
 }
 return out;
}
