export const MAPS=Object.freeze({
 rural:{id:'rural',name:'Backroads · Original',label:'BACKROADS / NIGHT RALLY'},
 forest:{id:'forest',name:'Northwood · Forest Rally',label:'NORTHWOOD / FOREST RALLY'}
});
export function normalizeMap(value){return Object.hasOwn(MAPS,value)?value:'rural';}
export function initialMap(query,saved=null){
 const value=new URLSearchParams(query).get('map');
 return normalizeMap(value??saved);
}
