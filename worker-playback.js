// Render on a monotonic simulation-tick clock, not on message arrival.
// Own the history: the transport returns superseded ArrayBuffers to the worker.
export function createWorkerPlayback(step,{delay=4,maxHistory=32,adaptive=false}={}){
 let history=[],tick=null,buffering=true,targetDelay=delay,refills=0,started=false,stable=0;
 function clear(){history=[];tick=null;buffering=true;targetDelay=delay;refills=0;started=false;stable=0;}
 function push(snapshot){
  const last=history.at(-1);
  if(last&&(snapshot.epoch!==last.epoch||snapshot.tick<last.tick))clear();
  const copy={...snapshot,buffer:snapshot.buffer.slice(0)};
  if(history.at(-1)?.tick===copy.tick)history[history.length-1]=copy;else history.push(copy);
  if(tick===null)tick=copy.tick;
  if(history.length>maxHistory){history.shift();tick=Math.max(tick,history[0].tick);}
 }
 function sample(dt){
  if(!history.length)return null;
  const latest=history.at(-1),lead=latest.tick-tick;
  if(buffering&&lead>=(adaptive&&started?1:targetDelay)){buffering=false;started=true;}
  if(!buffering){
   // Slowly recover excess latency without jumping forward or reversing time.
   const rate=adaptive?Math.max(.65,Math.min(1.10,1+(lead-targetDelay)*.045)):Math.max(.9,Math.min(1.15,1+(lead-targetDelay)*.025));
   tick=Math.min(latest.tick,tick+Math.max(0,dt)/step*rate);
   if(tick>=latest.tick){buffering=true;if(adaptive){refills++;stable=0;targetDelay=Math.min(9,delay+Math.ceil(refills/2));}}
   else if(adaptive){stable+=Math.max(0,dt);if(stable>3&&targetDelay>delay){targetDelay--;refills=Math.max(0,refills-2);stable=0;}}
  }
  while(history.length>1&&history[1].tick<=tick)history.shift();
  const a=history[0],b=history[1]??a;
  return {a,b,alpha:a===b?1:Math.max(0,Math.min(1,(tick-a.tick)/(b.tick-a.tick))),tick};
 }
 function rebuffer(){if(history.length){history=[history.at(-1)];tick=history[0].tick;buffering=true;targetDelay=delay;refills=0;started=false;stable=0;}}
 return {push,sample,clear,rebuffer};
}

// Variable-step presentation uses simulated seconds, not a nominal tick rate.
// On underrun hold the newest state, then resume immediately on new data.
export function createEventPlayback({maxPrediction=.12}={}){
 let history=[],time=null,interval=0;
 function clear(){history=[];time=null;interval=0;}
 function push(snapshot){
  const last=history.at(-1);
  if(last&&(snapshot.epoch!==last.epoch||snapshot.simTime<=last.simTime))clear();
  const copy={...snapshot,buffer:snapshot.buffer.slice(0)};
  if(history.length)interval=copy.simTime-history.at(-1).simTime;
  history.push(copy);if(time===null)time=copy.simTime;
  if(history.length>8){history.shift();time=Math.max(time,history[0].simTime);}
 }
 function sample(dt){
  if(!history.length)return null;
  const latest=history.at(-1),lead=latest.simTime-time;
  const rate=Math.max(.85,Math.min(1.25,1+(lead-interval)*4));
  time=Math.min(latest.simTime+maxPrediction,time+Math.max(0,dt)*rate);
  while(history.length>1&&history[1].simTime<=time)history.shift();
  const a=history[0],b=history[1]??a;
  return {a,b,alpha:a===b?1:Math.max(0,Math.min(1,(time-a.simTime)/(b.simTime-a.simTime))),prediction:Math.max(0,time-latest.simTime)};
 }
 function rebuffer(){if(history.length){history=[history.at(-1)];time=history[0].simTime;interval=0;}}
 return {push,sample,clear,rebuffer};
}
