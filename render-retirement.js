// Three r188's common (WebGPU/TSL) renderer retains a RenderObject until
// the object or material emits "dispose". Removing a Mesh from a scene or
// disposing its geometry alone is not enough. Keep shared assets intact.
export function retireRenderObject(object){
 object.removeFromParent();
 if(typeof object.dispose==='function')object.dispose();
 else object.dispatchEvent({type:'dispose'});
}
