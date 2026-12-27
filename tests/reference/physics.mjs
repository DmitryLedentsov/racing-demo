import R from 'rapier';
import * as T from 'three';
import {Vehicle,simulationDefaults} from '../../vehicle.js';
import {createImpacts} from '../../impacts.js';
import {createDamage} from '../../damage.js';
const dt=1/120;
const idle={gas:0,reverse:0,steer:0,hand:false};
const vector=v=>[v.x,v.y,v.z];
function snapshot(v){
 const q=v.body.rotation();
 return {p:vector(v.body.translation()),q:[q.x,q.y,q.z,q.w],velocity:vector(v.body.linvel()),angular:vector(v.body.angvel()),speed:v.speed,steer:v.steer,throttle:v.throttle,gear:v.gear,rpm:v.rpm,impact:v.impact,rearShock:v.rearShock,structuralDamage:v.structuralDamage,lamps:v.lampHealth.toArray(),wheels:v.wheels.map(w=>({length:w.length,load:w.load,omega:w.omega,slip:w.slip,contact:w.contact,wear:w.wear,detached:w.detached}))};
}
export async function physicsTrace(){
 await R.init();
 const results=[];
 for(const name of ['drive','slide','collision','damage']){
  const world=new R.World({x:0,y:-9.81,z:0});
  try{
   world.timestep=dt;
   world.createCollider(R.ColliderDesc.cuboid(200,.2,200).setTranslation(0,-.2,0));
   const track={spawn:{x:0,z:0,yaw:0},height:()=>0,surface:()=>({name:'ASPHALT',grip:1})};
   const a=new Vehicle(world,track),cars=[a],events=[];Object.assign(a.tune,simulationDefaults);a.reset();
   if(name==='collision'){const b=new Vehicle(world,track);Object.assign(b.tune,simulationDefaults);b.reset({x:-3.6,z:-1.35,yaw:0});cars.push(b);}
   const impacts=createImpacts(world,e=>events.push({impulse:e.impulse,metal:e.metal}));
   let damage;
   if(name==='damage'){
    const scene=new T.Scene(),body=new T.Group();body.add(new T.Mesh(new T.BoxGeometry(1.75,.7,4.2,8,4,20)));
    const wheels=a.wheels.map(()=>{const pivot=new T.Group(),spin=new T.Group(),g=new T.CylinderGeometry(.34,.34,.22).rotateZ(Math.PI/2);g.computeBoundingBox();const mesh=new T.Mesh(g);mesh.layers.set(1);spin.add(mesh);pivot.add(spin);return pivot;});
    damage=createDamage(world,scene,[{vehicle:a,view:{parts:{body,wheels},refreshContact(){}}}]);damage.setMode('full');
   }
   const frames=[];let tick=0;
   function run(count,command={}){
    const input={...idle,...command};
    for(let i=0;i<count;i++){
     for(const v of cars)v.step(dt,v===a?input:idle);
     world.step();impacts.scan(cars,dt,damage?.record);damage?.step(dt);
     for(const v of cars)v.afterStep();
     tick++;
     if(tick%30===0||i===count-1)frames.push({tick,input,cars:cars.map(snapshot),hits:impacts.stats,events:events.slice()});
    }
   }
   run(name==='collision'?60:name==='damage'?65:360);
   if(name==='drive'){run(360,{gas:1});run(120,{gas:.3,steer:.6});run(120,{gas:.3,steer:-.6});run(180,{reverse:1});}
   if(name==='slide'){a.body.setLinvel({x:4,y:0,z:8},true);run(60);run(90,{gas:.5,steer:1,hand:true});run(120,{steer:-.6});}
   if(name==='collision'){a.body.setLinvel({x:0,y:0,z:10},true);cars[1].body.setLinvel({x:8,y:0,z:10},true);run(90);}
   if(name==='damage'){
    for(let i=0;i<3;i++){const point=new T.Vector3(.8,.1,1.6).applyQuaternion(a.current.q).add(a.current.p);damage.record({a,point,normal:new T.Vector3(1,0,0),impulse:15000});damage.step(dt);damage.update();}
    run(60);damage.repair();run(160);
   }
   results.push({name,frames});
  }finally{world.free();}
 }
 return results;
}
