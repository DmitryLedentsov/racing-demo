// Combined-slip tire models, normalized by the available friction force.
// Generic road-tire calibration, not measured tire data.
export function tireForces(model, slip, alpha, capacity, front=true, surface={}) {
 return prepareTire(model,alpha,capacity,front,surface).forces(slip);
}
// Parameters are constant throughout a wheel's implicit solve.
export function prepareTire(model, alpha, capacity, front=true, surface={}) {
 if (!(capacity>0)) return {forceX:()=>0,forces:()=>({fx:0,fy:0})};
 const slipDen=.12*(surface.slipScale??1), y=-Math.tan(alpha)/((front?.043:.052)*(surface.angleScale??1));
 const pacejka=model==='pacejka';
 function scaleAt(r){
  let magnitude;
  if(pacejka) {
   // Magic Formula with C=1: monotone saturation keeps the implicit wheel
   // solver single-valued, including during braking and reverse motion.
   const B=1.5,E=.2,u=B*r;
   magnitude=Math.sin(Math.atan(u-E*(u-Math.atan(u))));
  } else {
   // Isotropic brush: elastic adhesion followed by progressive sliding.
   const q=Math.min(1,r/3);
   magnitude=1-(1-q)**3;
  }
  return capacity*magnitude/r;
 }
 return {
  forceX(slip){const x=slip/slipDen,r=Math.hypot(x,y);return r?x*scaleAt(r):0;},
  forces(slip){const x=slip/slipDen,r=Math.hypot(x,y);if(!r)return {fx:0,fy:0};const scale=scaleAt(r);return {fx:x*scale,fy:y*scale};}
 };
}
