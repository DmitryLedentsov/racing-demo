// One bit per dirty element. Long contiguous updates only need one map
// entry per 32 elements, while a single edit still uploads exactly one.
export function markDirty(pages,index){
 const page=index>>>5;
 pages.set(page,(pages.get(page)??0)|(1<<(index&31)));
}

// Some attributes are written before they are drawn (or while the renderer
// is paused). Preserve any pending changes and keep a bounded upload range.
export function updateSpan(attribute,first,end){
 if(first>=end)return;
 for(const range of attribute.updateRanges){
  first=Math.min(first,range.start);end=Math.max(end,range.start+range.count);
 }
 attribute.clearUpdateRanges();attribute.addUpdateRange(first,end-first);attribute.needsUpdate=true;
}

// Bridge small holes to cap the number of driver calls. Split on the
// largest gaps between occupied pages and trim both ends of each span.
export function uploadRanges(pages,buffers,limit,bulkLimit=limit){
 if(!pages.size)return 0;
 const keys=[...pages.keys()].sort((a,b)=>a-b),gaps=[];
 const start=k=>k*32+31-Math.clz32(pages.get(k)&-pages.get(k));
 const end=k=>k*32+32-Math.clz32(pages.get(k));
 for(let i=1;i<keys.length;i++){
  const gap=start(keys[i])-end(keys[i-1]);
  if(gap>4)gaps.push({i,gap});
 }
 gaps.sort((a,b)=>b.gap-a.gap);
 // Long wheel tracks may span an entire tile on reset. Allow extra
 // writes only if each saves at least 16 KiB of untouched vertices.
 if(bulkLimit>limit){
  const bytes=buffers.reduce((sum,b)=>sum+(b.stride??b.itemSize)*b.array.BYTES_PER_ELEMENT,0);
  while(limit<bulkLimit&&gaps[limit-1]?.gap*bytes>=16384)limit++;
 }
 const splits=gaps.slice(0,limit-1).map(g=>g.i).sort((a,b)=>a-b);
 splits.push(keys.length);
 let first=0,bytes=0;
 for(const split of splits){
  const from=start(keys[first]),to=end(keys[split-1]);
  for(const buffer of buffers){
   const stride=buffer.stride??buffer.itemSize;
   buffer.addUpdateRange(from*stride,(to-from)*stride);
   bytes+=(to-from)*stride*buffer.array.BYTES_PER_ELEMENT;
  }
  first=split;
 }
 for(const buffer of buffers)buffer.needsUpdate=true;
 pages.clear();
 return bytes;
}
