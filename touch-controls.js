// Capture keeps the release event reliable. Resolve slides from screen
// coordinates because the pointer event target remains the original button.
const channel={
 ArrowLeft:'steer',ArrowRight:'steer',ArrowUp:'pedals',ArrowDown:'pedals',Space:'hand'
};
export function createTouchControls(root){
 const buttons=Array.from(root.querySelectorAll('button[data-key]'));
 const fingers=new Map(),active=new Map(),taps=new Map();

 function refresh(){
  active.clear();
  // Map insertion order gives the most recent press on each axis priority.
  for(const finger of fingers.values()){
   if(finger.button)active.set(channel[finger.button.dataset.key],finger);
  }
  for(const button of buttons){
   const axis=channel[button.dataset.key];
   button.classList.toggle('pressed',active.get(axis)?.button===button);
  }
 }
 function assign(id,group,button){
  if(button)taps.delete(channel[button.dataset.key]);
  fingers.delete(id);
  fingers.set(id,{group,button,sampled:false});
  refresh();
 }
 function move(e){
  const finger=fingers.get(e.pointerId);
  if(!finger)return;
  const {clientX:x,clientY:y}=e;
  let next=document.elementFromPoint(x,y)?.closest('button[data-key]')??null;
  if(next?.parentElement!==finger.group)next=null;
  if(next===finger.button)return;
  // Tolerate slight drift beyond the outside edge of a small button.
  if(!next&&finger.button){
   const r=finger.button.getBoundingClientRect();
   if(x>=r.left-10&&x<=r.right+10&&y>=r.top-10&&y<=r.bottom+10)return;
  }
  assign(e.pointerId,finger.group,next);
 }
 function end(e){
  const finger=fingers.get(e.pointerId);
  if(!finger)return;
  const key=finger.button?.dataset.key,axis=channel[key];
  const tap=e.type==='pointerup'&&key&&!finger.sampled&&active.get(axis)===finger;
  fingers.delete(e.pointerId);
  refresh();
  // Preserve a completed sub-frame tap for exactly one physics step.
  // Never replay a cancelled gesture or override another held button.
  if(tap&&!active.has(axis))taps.set(axis,key);
 }
 for(const button of buttons){
  button.addEventListener('pointerdown',e=>{
   e.preventDefault();
   button.setPointerCapture(e.pointerId);
   assign(e.pointerId,button.parentElement,button);
  });
 }
 root.addEventListener('pointermove',move);
 for(const type of ['pointerup','pointercancel','lostpointercapture'])root.addEventListener(type,end);
 for(const type of ['selectstart','contextmenu'])root.addEventListener(type,e=>e.preventDefault());

 return {
  has(key,includeTaps=false){
   const axis=channel[key];
   return active.get(axis)?.button.dataset.key===key||(includeTaps&&taps.get(axis)===key);
  },
  get hasTaps(){return taps.size>0;},
  sampled(){
   for(const finger of fingers.values())finger.sampled=true;
   taps.clear();
  },
  clear(){
   fingers.clear();taps.clear();refresh();
  }
 };
}
