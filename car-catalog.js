const root=new URL('./assets/cars/',import.meta.url);
const image=/\.(?:png|jpe?g|webp)$/i;
const valid=s=>s.length>0&&!s.startsWith('.')&&!/[\\/\x00-\x1f]/.test(s);
const url=path=>new URL(path.split('/').map(encodeURIComponent).join('/'),root);

export function catalog(paths){
 const folders=new Map();
 for(const path of new Set(paths)){
  if(typeof path!=='string')continue;
  const parts=path.split('/');
  if(parts.length>2||!parts.every(valid))continue;
  const parent=parts.length===2?parts[0]+'/':'';
  if(!folders.has(parent))folders.set(parent,[]);
  folders.get(parent).push(parts.at(-1));
 }
 const models=[];
 for(const [parent,names] of folders){
  const textures=names.filter(name=>image.test(name)).map(name=>({name,url:url(parent+name).href}));
  for(const name of names.filter(n=>/\.fbx$/i.test(n))){
   const id=parent+name;
   models.push({id,label:id.slice(0,-4),name,url:url(id),textures});
  }
 }
 return models.sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}));
}

// Accept only direct children of the requested directory. Never follow
// parent links, external links or decoded separators in a listing.
async function listing(prefix=''){
 const base=url(prefix),res=await fetch(base,{cache:'no-store'});
 if(!res.ok)throw Error('Folder listing unavailable');
 const html=new DOMParser().parseFromString(await res.text(),'text/html');
 const paths=[],folders=new Set();
 for(const link of html.querySelectorAll('a[href]')){
  try{
   const child=new URL(link.getAttribute('href'),base);
   if(child.origin!==base.origin||!child.pathname.startsWith(base.pathname))continue;
   const folder=child.pathname.endsWith('/');
   const name=decodeURIComponent(child.pathname.slice(base.pathname.length).replace(/\/$/,''));
   if(!valid(name))continue;
   if(!folder)paths.push(prefix+name);
   else if(!prefix)folders.add(name+'/');
  }catch{/* Skip malformed links. */}
 }
 for(const folder of folders)paths.push(...await listing(folder).catch(()=>[]));
 return paths;
}
export async function discoverCars(){
 const live=catalog(await listing().catch(()=>[]));
 if(live.length)return live;
 const res=await fetch(url('catalog.json'),{cache:'no-store'});
 if(!res.ok)throw Error('Car catalog unavailable');
 const paths=await res.json();
 if(!Array.isArray(paths))throw Error('Invalid car catalog');
 return catalog(paths);
}

export function setupGarage(bundled,load){
 const get=id=>document.getElementById(id);
 const select=get('carList'),input=get('model'),refresh=get('carRefresh'),status=get('modelStatus');
 const sources=new Map([['impala',{label:'1979 Chevrolet Impala',files:()=>bundled}],
  ['retro',{label:'Retro Car',files:async()=>(await import('./assets/retro-car-bundle-v3.js')).retroCarFiles()}]]);
 let current='impala',busy=false;
 function options(){
  select.replaceChildren(...Array.from(sources,([id,source])=>new Option(source.label,id)));
  select.value=current;
 }
 function lock(on){busy=select.disabled=input.disabled=refresh.disabled=on;}
 async function scan(){
  if(busy)return;
  lock(true);
  try{
   const models=await discoverCars();
   for(const [id,m] of sources)if(m.url&&id!==current)sources.delete(id);
   for(const model of models)sources.set(model.id,model);
   options();
   get('carCount').textContent=models.length+' FBX · assets/cars/';
  }catch{get('carCount').textContent='Check assets/cars/catalog.json';}
  finally{lock(false);}
 }
 async function choose(id,manual){
  if(busy)return;
  const source=manual||sources.get(id);
  lock(true);status.textContent='Loading…';status.title='';
  try{
   let files;
   if(source.files)files=await source.files();
   else{
    const response=await fetch(source.url,{cache:'no-store'});
    if(!response.ok)throw Error('Cannot open '+source.name);
    files=[new File([await response.blob()],source.name),...source.textures];
   }
   const result=await load(files,source.url?source.id:null);
   current=id;
   if(manual)sources.set(id,manual);
   options();
   status.textContent=(result.label??source.label)+(result.missing?' · '+result.missing+' missing textures':'');
   status.title=result.missingFiles?.join(', ')||'';
  }catch(err){
   select.value=current;status.textContent=err.message||'Cannot load car';
  }finally{lock(false);select.blur();input.blur();}
 }
 select.onchange=()=>choose(select.value);
 refresh.onclick=()=>{refresh.blur();scan();};
 input.onchange=()=>{
  const files=Array.from(input.files),fbx=files.find(f=>/\.fbx$/i.test(f.name));
  input.value='';
  if(fbx)choose('manual',{label:'Local · '+fbx.name,files:()=>files});
  else status.textContent='Select an FBX file';
 };
 options();
 return scan;
}
