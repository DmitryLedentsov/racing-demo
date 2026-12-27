export function graphicsMode(query=''){
 const params=new URLSearchParams(query);
 return params.get('renderer')==='webgpu'||params.get('graphics')==='enhanced'?'enhanced':'oldschool';
}
// Node-side shader tests exercise the enhanced pipeline unless explicitly requested.
export const oldschoolGraphics=()=>typeof location!=='undefined'&&graphicsMode(location.search)==='oldschool';
