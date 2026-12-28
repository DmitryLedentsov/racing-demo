// The canvas and every intermediate target use the same physical dimensions.
// Keep the original fixed 1.5x option for saved settings.
export function renderSize(w,h,style,scale,mode,dpr=globalThis.devicePixelRatio||1){
 const limit=style===0?1000:style===2?900:650;
 const ratio=mode==='native'?1.5:mode==='fixed'?1:mode==='balanced'?Math.min(1.25,Math.max(1,dpr)):Math.min(1,limit/h);
 return [w,h].map(n=>Math.max(1,Math.floor(n*scale*ratio)));
}
