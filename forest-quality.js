// Northwood's renderer options are independent of general graphics presets.
export const LEVELS=Object.freeze({
 off: {roadFocus:'off',relief:'off',shadows:'off',ao:'off',aoAlgorithm:'off',sky:'off',foliage:'off',ground:'off',atmosphere:'off',reflections:'off',ssr:'off',distanceFade:'off',wind:'off',grade:'off'},
 low: {roadFocus:'on',relief:'low',shadows:'low',ao:'off',aoAlgorithm:'ssao',sky:'low',foliage:'low',ground:'low',atmosphere:'low',reflections:'low',ssr:'off',distanceFade:'on',wind:'off',grade:'off'},
 medium: {roadFocus:'on',relief:'low',shadows:'medium',ao:'low',aoAlgorithm:'ssao',sky:'high',foliage:'high',ground:'high',atmosphere:'high',reflections:'low',ssr:'off',distanceFade:'on',wind:'on',grade:'off'},
 high: {roadFocus:'on',relief:'high',shadows:'high',ao:'high',aoAlgorithm:'gtao',sky:'high',foliage:'high',ground:'high',atmosphere:'high',reflections:'high',ssr:'on',distanceFade:'on',wind:'on',grade:'on'}
});
export const SHADOW_LEVELS=Object.freeze({off:{size:0,range:0,lod:3,near:0,budget:0},low:{size:512,range:30,lod:3,near:14,budget:38000},medium:{size:1024,range:48,lod:3,near:26,budget:90000},high:{size:2048,range:75,lod:3,near:45,budget:225000}});
export const SETTINGS=Object.freeze({roadFocus:['off','on'],relief:['off','low','high'],shadows:['off','low','medium','high'],ao:['off','low','high'],aoAlgorithm:['off','ssao','gtao'],sky:['off','low','high'],foliage:['off','low','high'],ground:['off','low','high'],atmosphere:['off','low','high'],reflections:['off','low','high'],ssr:['off','on'],distanceFade:['off','on'],wind:['off','on'],grade:['off','on']});
export function forestQuality(preset='auto',mobile=false,custom={}){
 const choice=preset==='auto'?(mobile?'low':'medium'):preset;
 const out={...(LEVELS[choice]??LEVELS[mobile?'low':'medium'])};
 for(const [key,allowed] of Object.entries(SETTINGS))if(allowed.includes(custom[key]))out[key]=custom[key];
 if(custom.ground&&!SETTINGS.relief.includes(custom.relief))out.relief=custom.ground==='high'?'high':custom.ground==='low'?'low':'off';
 if(out.ao!=='off'&&out.aoAlgorithm==='off')out.aoAlgorithm='ssao';
 return out;
}
export function forestFog(weather,level='high'){
 if(level==='off')return 0;
 const density=weather==='rain'?.0045:weather==='snow'?.0058:.00165;
 return level==='low'?density*.75:density;
}
