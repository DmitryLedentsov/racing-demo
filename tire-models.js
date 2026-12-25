// Combined-slip tire models, normalized by the available friction force.
// Generic road-tire calibration, not measured tire data.
export function tireForces(model, slip, alpha, capacity, front=true, surface={}) {
 if (!(capacity>0)) return {fx:0,fy:0};
 const x=slip/(.12*(surface.slipScale??1)), y=-Math.tan(alpha)/((front?.043:.052)*(surface.angleScale??1));
 const r=Math.hypot(x,y);
 if (!r) return {fx:0,fy:0};
 let magnitude;
 if(model==='pacejka') {
  // Magic Formula with C=1: monotone saturation keeps the implicit wheel
  // solver single-valued, including during braking and reverse motion.
  const B=1.5,E=.2,u=B*r;
  magnitude=Math.sin(Math.atan(u-E*(u-Math.atan(u))));
 } else {
  // Isotropic brush: elastic adhesion followed by progressive sliding.
  const q=Math.min(1,r/3);
  magnitude=1-(1-q)**3;
 }
 const scale=capacity*magnitude/r;
 return {fx:x*scale,fy:y*scale};
}
