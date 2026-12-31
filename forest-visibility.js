// Conservative projected crown occupancy. This is a priority estimate, never
// an occlusion cull: a transparent crown can conceal only part of another tree.
import * as T from 'three';
const W=20,H=12;
const smooth=(a,b,x)=>{const t=T.MathUtils.clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
export function roadPriority(distance){return 1+1.9*smooth(7,38,Math.max(0,distance));}
export function createForestRankScratch(){return {grid:new Float32Array(W*H),point:new T.Vector3(),sorted:[]};}
export function rankForestView(candidates,camera,roadFocused=true,adjustLevel=true,scratch=createForestRankScratch()){
 const {grid,point,sorted}=scratch,p=camera.projectionMatrix.elements;
 grid.fill(0);sorted.length=candidates.length;
 // A depth-ordered, small screen grid identifies foreground canopy instead of
 // treating every tree in the camera frustum as equally visible.
 for(let i=0;i<candidates.length;i++)sorted[i]=candidates[i];
 sorted.sort((a,b)=>a.d-b.d||a.e.id-b.e.id);
 for(const v of sorted){
  point.copy(v.e.crown??v.e.sphere.center).applyMatrix4(camera.matrixWorldInverse);
  const z=Math.max(.2,-point.z),r=v.e.sphere.radius;
  const cx=point.x*p[0]/z,cy=point.y*p[5]/z,rx=Math.min(2,(v.e.crownWidth??r*.55)*p[0]/z),ry=Math.min(2,(v.e.crownHeight??r*.68)*p[5]/z);
  let covered=0,count=0;
  if(-point.z>r*.55&&rx>0&&ry>0){
   const x0=Math.max(0,Math.floor((cx-rx+1)*W/2)),x1=Math.min(W-1,Math.floor((cx+rx+1)*W/2));
   const y0=Math.max(0,Math.floor((cy-ry+1)*H/2)),y1=Math.min(H-1,Math.floor((cy+ry+1)*H/2));
   for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const dx=((x+.5)*2/W-1-cx)/rx,dy=((y+.5)*2/H-1-cy)/ry;
    if(dx*dx+dy*dy>1.08)continue;
    const i=y*W+x;covered+=grid[i];count++;
    // One foreground crown is deliberately insufficient to label a tree hidden.
    grid[i]=1-(1-grid[i])*.64;
   }
  }
  v.coverage=count?covered/count:0;
  const side=roadFocused?(v.e.roadWeight??roadPriority(v.e.roadDistance??0)):1;
  const central=1+.22*Math.min(1,Math.abs(cx));
  v.priority=v.d*central*side*(1+1.65*v.coverage);
  if(adjustLevel&&roadFocused&&v.d>22){
   if(v.coverage>.78&&(v.e.roadDistance??0)>7)v.level=Math.max(v.level,2);
   if(v.coverage>.65&&(v.e.roadDistance??0)>25)v.level=Math.max(v.level,2);
  }
 }
 sorted.length=0;
 return candidates;
}
// Approximate where a tall tree can cast onto either road. Never exclude the
// off-screen caster solely because its crown misses the camera frustum.
export function roadShadowPriority(roadDistance,landingDistance,nearDistance,viewPriority){
 const road=Math.min(roadDistance,landingDistance);
 return nearDistance*(1+1.7*smooth(4,32,road))*(viewPriority?0.83:1);
}
