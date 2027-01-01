import * as T from 'three';
export const PHOTO_CELL=128,PHOTO_COLUMNS=8,PHOTO_SIZE=1024;
export const PHOTO={dust:[0,8,48,56],water:16,flake:32,grass:37,smoke:40,clod:44};
let atlas;
export function particlePhotoAtlas(){
 if(atlas)return atlas;
 const blank=document.createElement('canvas');blank.width=blank.height=1;
 atlas=new T.CanvasTexture(blank);atlas.name='Photographic precipitation and wheel VFX';
 atlas.flipY=false;atlas.colorSpace=T.NoColorSpace;atlas.minFilter=T.LinearMipmapLinearFilter;atlas.magFilter=T.LinearFilter;atlas.generateMipmaps=true;
 new T.TextureLoader().load(new URL('./assets/vfx/particle-photos.png?v=photo1',import.meta.url).href,loaded=>{
  atlas.image=loaded.image;atlas.needsUpdate=true;atlas.userData.ready=true;loaded.dispose();
 },undefined,error=>console.warn('Particle photo atlas unavailable',error));
 return atlas;
}
export function photoUV(index){
 const x=(index%PHOTO_COLUMNS)*PHOTO_CELL,y=Math.floor(index/PHOTO_COLUMNS)*PHOTO_CELL;
 return [(x+.5)/PHOTO_SIZE,(y+.5)/PHOTO_SIZE,(x+PHOTO_CELL-.5)/PHOTO_SIZE,(y+PHOTO_CELL-.5)/PHOTO_SIZE];
}
