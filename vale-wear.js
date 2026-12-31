// Several generations of rally traffic. Each pair is a different wheelbase
// width and line through the bend; the tracks cross and wear into one another.
export const PASSES=[
 {shift:-.46,half:.78,width:.105,depth:.010,weight:.66,phase:1.2,pitch:.115},
 {shift:.47,half:.83,width:.108,depth:.012,weight:.76,phase:4.1,pitch:.132},
 {shift:.03,half:.74,width:.092,depth:.008,weight:.49,phase:7.3,pitch:.102},
 {shift:-.91,half:.88,width:.088,depth:.004,weight:.28,phase:2.8,pitch:.148}
];
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
function path(pass,z){return pass.shift+.23*Math.sin(z*.038+pass.phase)+.13*Math.sin(z*.113-pass.phase*.62);}
export function roadWearRow(z){return PASSES.map(pass=>({center:path(pass,z),half:pass.half,width:pass.width,depth:pass.depth*(.45+.55*smooth(-.62,.65,Math.sin(z*.51+pass.phase)*Math.cos(z*.077+pass.phase)))}));}
export function wornRoadRelief(offset,z,row=roadWearRow(z)){
 let height=0;
 for(const pass of row){
  const r=Math.abs(Math.abs(offset-pass.center)-pass.half);
  height-=pass.depth*Math.exp(-((r/(pass.width*.76))**2));
  height+=pass.depth*.25*Math.exp(-(((r-pass.width*1.12)/.07)**2));
 }
 return Math.max(-.025,Math.min(.012,height));
}

