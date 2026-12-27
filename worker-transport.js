// Three transferable slots; ownership is either local or with the receiver.
export function createSnapshotPool(count=3){
 const slots=Array.from({length:count},()=>({buffer:null,busy:false}));
 return {
  acquire(bytes){const id=slots.findIndex(s=>!s.busy);if(id<0)return null;const s=slots[id];if(s.buffer?.byteLength!==bytes)s.buffer=new ArrayBuffer(bytes);s.busy=true;const buffer=s.buffer;s.buffer=null;return {id,buffer};},
  release(id,buffer){const s=slots[id];if(!s?.busy||!(buffer instanceof ArrayBuffer))throw new Error('Invalid snapshot return');s.buffer=buffer;s.busy=false;}
 };
}
export const zeroInput=()=>({gas:0,reverse:0,steer:0,hand:false});
function mergeTaps(previous,next,held){
 const taps={...previous,...next};
 // A later held command wins, even before acknowledgement or a physics tick.
 if(held.steer)delete taps.steer;
 if(held.gas||held.reverse){delete taps.gas;delete taps.reverse;}
 return taps;
}
// One message in flight, one replaceable pending held state. Tap overrides
// survive coalescing, and are consumed once by the simulation, not by RAF.
// Acknowledge receipt immediately so the latest held state need not wait for a tick.
export function createInputSender(send){
 let sequence=0,inFlight=null,pending=null,last=null;
 function flush(){if(inFlight!==null||!pending)return;const {input,tap}=pending;pending=null;inFlight=++sequence;send({sequence:inFlight,input,tap});}
 return {
  update(input,tap=null){input={...input};const key=JSON.stringify(input);if(key===last&&!tap)return;last=key;pending={input,tap:mergeTaps(pending?.tap,tap,input)};flush();},
  ack(id){if(id===inFlight){inFlight=null;flush();}},
  clear(){pending=null;inFlight=null;last=null;}
 };
}
export function createInputReceiver(){
 let held=zeroInput(),tap=null,sequence=null,steerSteps=0;
 return {
  receive(m){
   held=m.input;sequence=m.sequence;
   tap=mergeTaps(tap,m.tap,held);
   // A sub-frame thumb tap used to reach the steering filter for just
   // 8 ms. Give it four 120 Hz ticks, independent of RAF and worker lag.
   if(held.steer)steerSteps=0;
   else if(m.tap?.steer)steerSteps=4;
  },
  step(){
   const input=tap?{...held,...tap}:held;
   const result={input,sequence};
   tap=steerSteps>1?{steer:tap.steer}:null;
   if(steerSteps)steerSteps--;
   sequence=null;
   return result;
  },
  clear(){held=zeroInput();tap=null;sequence=null;steerSteps=0;}
 };
}
// Never extrapolate beyond a completed physical step.
export function snapshotAlpha(now,received,step){return Math.max(0,Math.min(1,(now-received)/(step*1000)));}

// At most one unacknowledged publication. Dirty state is a flag, not a queue.
export function createLatestSnapshotSender(pool,bytes,capture,send,onPoolMiss=()=>{}){
 let dirty=false,inFlight=null,sequence=0;
 function flush(){
  if(!dirty||inFlight!==null)return;
  const slot=pool.acquire(bytes());if(!slot){onPoolMiss();return;}
  const snapshot=capture(slot.buffer);dirty=false;inFlight=++sequence;
  send({type:'snapshot',snapshot,slot:slot.id,sequence:inFlight});
 }
 return {
  publish(){dirty=true;flush();},
  ack(id,recycled){if(id!==inFlight||inFlight===null)return false;
   if(recycled)pool.release(recycled.slot,recycled.buffer);
   inFlight=null;flush();return true;
  }
 };
}
