// Some WebGPU implementations accept a large backlog before submit() stalls.
// Keep one frame executing and one queued. The animation loop remains free
// to service input and only advances its timestamp on a real game frame.
export function createFramePacer(renderer){
 const queue=renderer.backend?.device?.queue;
 if(!queue?.onSubmittedWorkDone)return null;
 let pending=0,skipped=0,latencyMs=null;
 return {
  ready(){
   if(pending<2)return true;
   skipped++;
   return false;
  },
  submitted(){
   const start=performance.now();
   pending++;
   function complete(){pending--;latencyMs=performance.now()-start;}
   queue.onSubmittedWorkDone().then(complete,complete);
  },
  snapshot(){return {pending,skipped,latencyMs};}
 };
}

// Some WebGL runs deliver two animation callbacks in a burst (e.g. 28/8 ms).
// Shift only the early start toward the midpoint. Measure the input cadence
// independently of our own timer so a regular display never gets an FPS cap.
export function createBurstPacer(draw,clock=globalThis){
 let previous=null,interval=0,confidence=0,timer=null;
 function reset(){
  if(timer!==null)clock.clearTimeout(timer);
  previous=timer=null;interval=confidence=0;
 }
 function frame(raf){
  // If another animation callback beats the timer, use the newer callback.
  // Never run two draws back-to-back to repay a missed deadline.
  if(timer!==null)reset();
  const gap=previous===null?0:raf-previous;
  const long=interval;
  previous=raf;interval=gap;
  if(gap<=0||gap>45)confidence=0;
  if(long>=21&&long<=36&&gap>=4&&gap<=14&&long>=gap*1.65){
   confidence=Math.min(6,confidence+3);
   if(confidence>=4){
    const target=raf+Math.min(10,(long-gap)*.5);
    const wait=target-clock.performance.now();
    if(wait>=2){
     timer=clock.setTimeout(()=>{
      timer=null;
      draw(clock.performance.now(),raf);
     },wait);
     return;
    }
   }
  }else confidence=Math.max(0,confidence-1);
  draw(raf,raf);
 }
 return {frame,reset};
}
