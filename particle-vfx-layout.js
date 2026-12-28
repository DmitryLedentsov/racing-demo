// Fixed atlas layout; indices use top-left row order on both render backends.
export const TIRE_ATLAS_SIDE=2048,TIRE_TILE=512,TIRE_COLUMNS=4;
export const LENS_TILE=128,LENS_COLUMNS=4,LENS_VARIANTS=8;
const rows={dust:0,smoke:0,mud:1,snow:2,water:3};
export function tireSprite(kind,dust=false,burnout=false,random=Math.random){
 const row=rows[kind]??(dust&&!burnout?rows.dust:rows.smoke);
 return row*TIRE_COLUMNS+Math.min(3,Math.max(0,Math.floor(random()*4)));
}
// Cloud variants represent a larger but less opaque volume; the positions,
// velocity, collision, and lifetime of the existing particles are untouched.
export function tireSpriteScale(sprite){
 if(sprite===8||sprite===9)return 2.45;
 if(sprite===12||sprite===13)return 3.2;
 if(sprite>=14)return 2.0;
 return sprite>=4&&sprite<=7?1.30:1.10;
}
export function tireSpriteOpacity(sprite){
 if(sprite===8||sprite===9)return .44;
 if(sprite===12||sprite===13)return .27;
 if(sprite>=14)return .88;
 return sprite>=4&&sprite<=7?.84:sprite===2||sprite===3?.72:1;
}
export function lensSprite(random=Math.random){return Math.min(LENS_VARIANTS-1,Math.max(0,Math.floor(random()*LENS_VARIANTS)));}
export function lensTileOrigin(index){return [(index%LENS_COLUMNS)*LENS_TILE,Math.floor(index/LENS_COLUMNS)*LENS_TILE];}
