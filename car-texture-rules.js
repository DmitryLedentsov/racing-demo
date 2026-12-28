// The FBX exporter dropped the material links for these two supplied models.
// Reattach only the exact corresponding local files, never a global atlas.
const subaruFamilies={
 livery:'Subaru_Impreza_livery',wheel:'Subaru_wheel',bottom:'Subaru_Impreza_bottom',
 glass:'Subaru_Impreza_glass','window frame':'Subaru_Impreza_window_frame',
 clip:'Subaru_clip',headlights:'Subaru_headlights',taillight:'Subaru_taillight',
 'licence plate':'Subaru_licence_plate'
};
export const basename=path=>path.split(/[\\/]/).pop().toLowerCase();
export const stem=path=>basename(path).replace(/\.[^.]+$/,'');
export function makeTextureResolver(files,aliases={}){
 const names=new Map(),stems=new Map();
 for(const f of files){
  names.set(basename(f.name),f);
  const k=stem(f.name);stems.set(k,stems.has(k)?null:f);
 }
 return path=>{
  const key=basename(path),alias=aliases[key];
  return names.get(key)||(alias?names.get(basename(alias)):null)||stems.get(stem(key))||null;
 };
}
export function importedTextureRules(fbx,files){
 const key=basename(fbx),exists=name=>files.some(f=>basename(f.name)===name);
 const retro=key==='car.fbx'&&(exists('car-red.webp')||exists('car-black.webp'));
 const atlas=key==='1979 chevrolet impala.fbx'?'Civil.webp':retro?(exists('car-red.webp')?'Car-red.webp':'Car-black.webp'):null;
 return {atlas,aliases:retro?{
  '5car 1_car 1 mat_diffuse.png':atlas,'4car 1_car 1 mat_diffuse.png':atlas,
  'emissive.png':'Car-emissive.png'
 }:{},material(name){
  const n=name.toLowerCase();
  // Both Lada batch files contain three different embedded images named
  // NG.png. Three's FBXLoader indexes embedded videos by filename, so the
  // last image replaces the diffuse and normal. Use the byte-exact originals.
  if(/^lada_2107(?:-1)?\.fbx$/i.test(key)&&n==='ng.001')return {diffuse:'NG_BaseColor.png',replaceEmbedded:true,cutout:true};
  if(key==='toyama.fbx'&&/^body_(paint|plastic|alloy)$/.test(n))return {tint:true};
  if(key==='model.fbx'&&n.startsWith('niva_'))return {diffuse:n+'_albedo.jpg',glass:n==='niva_glass',cutout:n==='niva_interior'||n==='niva_needle'};
  if(key==='subaru impreza free.fbx'){
   const family=subaruFamilies[n];
   if(n==='grill')return {diffuse:'Plane.001_Plane.003_grill.png',cutout:true};
   if(family)return {family,glass:n==='glass',emissive:n==='headlights'?'headlights_emmision.jpeg':n==='taillight'?'taillight_emmision.jpeg':null};
  }
  if(key==='gt.fbx'&&n==='vidrios')return {glass:true};
  if(key==='delthf.fbx'&&n==='ucb_lights_and_glass_transperent')return {glass:true};
  return {};
 }};
}
