// Three r188's common (WebGPU/TSL) renderer retains a RenderObject until
// the object or material emits "dispose". Removing a Mesh from a scene or
// disposing its geometry alone is not enough. Keep shared assets intact.
export function retireRenderObject(object){
 object.removeFromParent();
 if(typeof object.dispose==='function')object.dispose();
 else object.dispatchEvent({type:'dispose'});
}

// Instance batches borrow the immutable vertex/index attributes of the source
// mesh. Three's geometry disposal releases every attached GPU buffer, including
// buffers still used by a shadow proxy or another LOD bucket. Detach borrowed
// attributes before releasing the batch's own instance attributes and VAO.
export function retireBorrowedGeometry(geometry,source){
 if(geometry===source)return;
 if(geometry.index===source.index)geometry.setIndex(null);
 for(const name of Object.keys(geometry.attributes))if(geometry.attributes[name]===source.attributes[name])geometry.deleteAttribute(name);
 geometry.dispose();
}
