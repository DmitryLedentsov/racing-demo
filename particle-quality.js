export const PARTICLE_QUALITY=Object.freeze({
 off:{capacity:0,rate:0,emit:0,rival:0,distance:0,maxPixels:1,solids:0,precipitation:0,rainOptics:false,splashes:0},
 low:{capacity:96,rate:18,emit:.45,rival:0,distance:0,maxPixels:48,solids:16,precipitation:.45,rainOptics:false,splashes:8},
 medium:{capacity:240,rate:24,emit:.72,rival:.55,distance:38,maxPixels:72,solids:40,precipitation:.72,rainOptics:false,splashes:24},
 high:{capacity:560,rate:100/3,emit:1,rival:1,distance:95,maxPixels:96,solids:96,precipitation:1,rainOptics:true,splashes:56},
 ultra:{capacity:760,rate:40,emit:1,rival:1,distance:150,maxPixels:112,solids:144,precipitation:1,rainOptics:true,splashes:96}
});
