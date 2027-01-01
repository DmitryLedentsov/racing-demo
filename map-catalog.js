export const MAPS=Object.freeze({
 rural:{id:'rural',name:'Backroads · Original',label:'BACKROADS / NIGHT RALLY'},
 vale:{id:'vale',name:'Pinevale · 8.22 km',label:'PINEVALE / MIXED SURFACE'}
});
export function normalizeMap(value){return value==='forest'?'vale':Object.hasOwn(MAPS,value)?value:'rural';}
export function initialMap(query,saved=null){
 const value=new URLSearchParams(query).get('map');
 return normalizeMap(value??saved);
}
