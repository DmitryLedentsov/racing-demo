import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {catalog} from '../car-catalog.js';
import {modelYaw,wheelName,splitAxles} from '../car-import.js';

test('folder entries resolve relative to the game, preserve case and isolate textures',()=>{
 const cars=catalog(['road.FBX','road.FBX','road.webp','Sub dir/road.fbx','Sub dir/wheel.png',
  'Sub dir/extra/a.fbx','../other.fbx','/outside.fbx','a\\b.fbx','https://bad.test/car.fbx',
  'Sub dir/../b.fbx','Sub dir/other.txt',null,'Sub dir/А #1.fbx']);
 assert.equal(cars.length,3);
 const root=cars.find(c=>c.id==='road.FBX'),sub=cars.find(c=>c.id==='Sub dir/road.fbx');
 assert.deepEqual(root.textures.map(t=>t.name),['road.webp']);
 assert.deepEqual(sub.textures.map(t=>t.name),['wheel.png']);
 assert.match(sub.textures[0].url,/assets\/cars\/Sub%20dir\/wheel\.png$/);
 assert.match(cars.find(c=>c.name.includes('#')).url.pathname,/%D0%90%20%231\.fbx$/);
});

function orientation(names,front){
 const group=new T.Group();
 for(const [i,name] of names.entries()){
  const m=new T.Mesh(new T.BoxGeometry(.2,.2,.2));
  m.name=name;m.position.copy(front).multiplyScalar(i<2?1:-1);group.add(m);
 }
 group.position.set(13,1,-5);group.updateMatrixWorld(true);
 const size=new T.Box3().setFromObject(group).getSize(new T.Vector3());
 return front.clone().applyAxisAngle(new T.Vector3(0,1,0),modelYaw(group,size));
}
test('named front wheels point down +Z after import along any horizontal axis',()=>{
 const names=['FL','FR','RL','RR'].map(s=>'AstiStradale89_WheelStock_'+s);
 assert.ok(names.every(wheelName));assert.ok(!wheelName('AstiStradale89_Steering_Wheel'));
 for(const [x,z] of [[1,0],[-1,0],[0,1],[0,-1]]){
  assert.ok(orientation(names,new T.Vector3(x,0,z)).z>.999);
 }
});

test('named bumpers resolve orientation when wheel names carry no direction',()=>{
 assert.ok(orientation(['Bumper_Front','Headlights','Bumper_Rear','TailLights'],new T.Vector3(1,0,0)).z>.999);
 assert.ok(orientation(['Wheel_0','Wheel_1','Wheel_2','Wheel_3'],new T.Vector3(0,0,1)).z>.999);
});

test('paired axle geometry is separated without losing groups or UVs',()=>{
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute([-1,0,0,-1,1,0,-1,0,1,1,0,0,1,1,0,1,0,1],3));
 g.setAttribute('uv',new T.Float32BufferAttribute([0,0,0,1,1,0,1,1,1,0,0,1],2));
 g.setIndex([0,1,2,3,4,5]);g.addGroup(0,3,2);g.addGroup(3,3,1);
 const axle=new T.Mesh(g),wheels=splitAxles([axle,axle]);
 assert.equal(wheels.length,4);
 assert.deepEqual(wheels.map(m=>m.geometry.groups[0].materialIndex),[2,1,2,1]);
 assert.equal(wheels[1].geometry.attributes.uv.getX(0),1);
 assert.equal(wheels[0].geometry.boundingBox.max.x,-1);
 g.setIndex([0,1,3,3,4,5]);
 assert.equal(splitAxles([axle,axle]).length,2);
});
