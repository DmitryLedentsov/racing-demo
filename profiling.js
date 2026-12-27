// Opt-in bounded capture; frame intervals are not capped by the simulation dt.
export function summarize(values){
 if(!values.length)return null;
 const sorted=values.slice().sort((a,b)=>a-b),mean=values.reduce((a,b)=>a+b,0)/values.length;
 return {count:values.length,mean,p50:sorted[Math.ceil(values.length*.5)-1],p99:sorted[Math.ceil(values.length*.99)-1],max:sorted.at(-1)};
}
export function createProfiler({capacity=120000}={}){
 let run=null;
 return {
  get active(){return !!run;},
  start(now,mode,tick){if(run)throw Error('Capture already running');run={now,mode,tick,last:null,frames:[],cpu:[],invalid:null};},
  invalidate(reason){if(run)run.invalid??=reason;},
  frame(now,cpu,mode){if(!run)return;if(mode!==run.mode)run.invalid??='Physics mode changed';if(run.cpu.length>=capacity){run.invalid??='Sample capacity exceeded';return;}if(run.last!==null&&now>run.last)run.frames.push(now-run.last);run.last=now;run.cpu.push(cpu);},
  stop(now,tick){if(!run)throw Error('No capture running');const r=run;run=null;const frame=summarize(r.frames),seconds=(now-r.now)/1000;return {mode:r.mode,seconds,ticks:tick-r.tick,ticksPerSecond:seconds>0?(tick-r.tick)/seconds:null,fps:frame?1000/frame.mean:null,frameMs:frame,cpuMs:summarize(r.cpu),invalid:r.invalid};}
 };
}
