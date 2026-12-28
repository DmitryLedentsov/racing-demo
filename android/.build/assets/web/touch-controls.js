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
  // Keep the thumb on the steering axis above/below the buttons. A
  // small dead band around the divider prevents flips from contact jitter.
  let next=null;
  for(const button of buttons){
   if(button.parentElement!==finger.group)continue;
   const steering=channel[button.dataset.key]==='steer';
   const r=button.getBoundingClientRect();
   const margin=steering?Math.min(32,(r.bottom-r.top)*.5):10;
   if(y<r.top-margin||y>r.bottom+margin)continue;
   const edge=steering?4:0;
   if(x>=r.left+edge&&x<=r.right-edge){next=button;break;}
   if(button===finger.button&&x>=r.left-10&&x<=r.right+10)next=button;
  }
  if(next===finger.button)return;
  assign(e.pointerId,finger.group,next);
 }
 function end(e){
  const finger=fingers.get(e.pointerId);
  if(!finger)return;
  const key=finger.button?.dataset.key,axis=channel[key];
  const tap=e.type==='pointerup'&&key&&!finger.sampled&&active.get(axis)===finger;
  fingers.delete(e.pointerId);
  refresh();
  // Forward a completed sub-frame tap to the simulation exactly once.
  // Never replay a cancelled gesture or override another held button.
  if(tap&&!active.has(axis))taps.set(axis,key);
 }
 for(const button of buttons){
  button.addEventListener('pointerdown',e=>{
   e.preventDefault();
   // A delayed pointerdown can arrive after the platform ended capture.
   // Window listeners still handle releases outside the originating pad.
   try{button.setPointerCapture?.(e.pointerId);}catch{/* No active pointer. */}
   assign(e.pointerId,button.parentElement,button);
  });
 }
 const events=root.ownerDocument?.defaultView??root;
 events.addEventListener('pointermove',move,true);
 for(const type of ['pointerup','pointercancel','lostpointercapture'])events.addEventListener(type,end,true);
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
