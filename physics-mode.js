export function resolvePhysicsMode(mode,{workerAvailable=false,cores=0}={}){
 if(!workerAvailable)return 'single';
 return mode==='worker'||(mode==='auto'&&cores>=4)?'worker':'single';
}
export function initialPhysicsMode(query){
 const mode=new URLSearchParams(query).get('physics');
 return ['single','worker','auto'].includes(mode)?mode:'single';
}
export function physicsPaused({hidden=false,paused=false,transition=false}={}){
 return hidden||paused||transition;
}
