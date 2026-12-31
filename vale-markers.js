import * as T from 'three';
// Checkered fabric at the timing line and distance boards on the approach.
export function addValeMarkers(scene,track){
 const wood=new T.MeshStandardMaterial({color:0x735639,roughness:.92});
 const post=new T.BoxGeometry(.15,1,.15),markers=[];
 function marker(z,title,width,height,lateral,top){
  const x=track.center(z)+lateral,y=track.height(x,z),group=new T.Group();
  const c=document.createElement('canvas');c.width=1024;c.height=192;
  const g=c.getContext('2d');g.fillStyle='#192624';g.fillRect(0,0,1024,192);
  g.fillStyle='#eb8d4a';g.fillRect(0,175,1024,17);
  g.fillStyle='#fff1d2';g.textAlign='center';g.font='italic 900 126px sans-serif';g.fillText(title,512,136,720);
  for(let i=0;i<3;i++)for(let j=0;j<4;j++)if((i+j)%2===0)for(const l of [0,892])g.fillRect(l+i*44,j*44,44,44);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const sign=new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshBasicMaterial({map,side:T.DoubleSide}));
  sign.position.set(x,y+top,z);sign.rotation.y=Math.PI+Math.atan(track.slope(z));group.add(sign);
  for(const side of [-1,1]){
   const off=side*(width/2-.08),px=x+off*Math.cos(sign.rotation.y),pz=z-off*Math.sin(sign.rotation.y);
   const bottom=track.height(px,pz)-.25,h=y+top+.15-bottom;
   const pole=new T.Mesh(post,wood);pole.scale.y=h;pole.position.set(px,bottom+h/2,pz+.12);pole.userData.staticMultiDraw=true;group.add(pole);
  }
  scene.add(group);group.updateMatrixWorld(true);
  markers.push({group,box:new T.Box3().setFromObject(group)});
 }
 marker(track.finishZ,'FINISH',11.4,1.55,0,5.75);
 marker(4,'PINEVALE',11.4,1.5,0,5.8);
 for(const d of [100,300,1000,2000,3000,4000,5000,6000,7000,8000]){
  let z=track.finishZ;
  while(track.length-track.distanceAt(z)<d)z-=.5;
  marker(z,d<1000?d+' M':d/1000+' KM',2.45,.64,-(track.profile(z).width+2.35)*Math.hypot(track.slope(z),1),1.65);
 }
 return markers;
}
