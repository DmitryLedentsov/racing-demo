// Wait for the new race epoch, not an old frame already in flight. A loading
// screen is only needed if the worker has not settled within the grace period.
export function createRaceResetGate({show,hide,delay=300,setTimer=setTimeout,clearTimer=clearTimeout}){
 let request=null;
 function cancel(){
  if(!request)return;
  clearTimer(request.timer);
  if(request.shown)hide();
  request=null;
 }
 function begin(epoch){
  if(request)return false;
  const r=request={epoch,confirmed:false,shown:false,timer:null};
  r.timer=setTimer(()=>{if(request===r){r.shown=true;show();}},delay);
  return true;
 }
 function snapshot(epoch,blocked){
  if(!request||epoch===request.epoch&&!request.confirmed)return;
  request.confirmed=true;
  if(!blocked)cancel();
 }
 function blocked(value){if(request?.confirmed&&!value)cancel();}
 return {begin,snapshot,blocked,cancel,get pending(){return !!request;},get awaitingEpoch(){return !!request&&!request.confirmed;}};
}
