// SI units: rad/s, metres, N, Nm, kg m². Backward Euler for the stiff
// longitudinal tire coupling; saturation also limits the reaction on the wheel.
export function stepWheel({omega, speed, radius, inertia=1.6, driveTorque=0,
 brakeTorque=0, capacity=0, tireForce=null, dt}) {
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 const free=omega+driveTorque*dt/inertia;
 const reference=Math.max(2,Math.abs(speed));
 // With no tire reaction, only static/kinetic brake friction remains.
 if(capacity===0 && brakeTorque>=0 && inertia>0 && dt>0){
  const next=Math.abs(-free*inertia/dt)>brakeTorque
   ? Math.sign(free)*Math.max(0,Math.abs(free)-brakeTorque*dt/inertia):0;
  return {omega:next,force:0,slip:(next*radius-speed)/reference};
 }
 const stiffness=capacity/(.12*reference);
 const forceAt=w=>clamp(tireForce?tireForce((w*radius-speed)/reference):stiffness*(w*radius-speed),-capacity,capacity);
 // Solve I*(next-free)/dt + R*Fx(next) + brake = 0. Static
 // brake friction can hold zero speed without reversing wheel rotation.
 const residual=w=>(w-free)*inertia/dt+radius*forceAt(w);
 const atZero=residual(0);
 let next=0;
 if(Math.abs(atZero)>brakeTorque){
  const sign=atZero<0?1:-1;
  const target=-sign*brakeTorque;
  // The monotone residual has a unique root; bracket using bounded torques.
  const span=(radius*capacity+brakeTorque)*dt/inertia;
  let lo=free-span,hi=free+span;
  for(let i=0;i<24;i++){
   const mid=(lo+hi)*.5;
   if(residual(mid)<target)lo=mid;else hi=mid;
  }
  next=(lo+hi)*.5;
 }
 return {omega:next,force:forceAt(next),slip:(next*radius-speed)/reference};
}
