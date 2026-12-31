import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createBurstPacer} from '../frame-pacing.js';
import {analyzeFrames} from '../diagnostic-capture.js';

function replay(times,late=0){
 let now=0,timer=null;
 const draws=[];
 const clock={
  performance:{now:()=>now},
  setTimeout(fn,wait){timer={fn,at:now+Math.floor(wait)+late};return 1;},
  clearTimeout(){timer=null;}
 };
 function flush(){
  now=timer.at;
  const fn=timer.fn;
  timer=null;fn();
 }
 const pacer=createBurstPacer((time,raw)=>draws.push({time,raw}),clock);
 for(const [raf,delay] of times){
  if(timer&&timer.at<=raf+delay)flush();
  now=raf+delay;
  pacer.frame(raf);
 }
 if(timer)flush();
 return draws;
}
function sequence(gaps){
 let t=0;
 return [[0,0],...gaps.map(gap=>[t+=gap,0])];
}
test('WebGL burst correction leaves steady rates and isolated stalls untouched',()=>{
 for(const gap of [6.94,8.33,16.67,30]){
  const times=sequence([...Array(20).fill(gap),28,8,...Array(20).fill(gap)]);
  for(const d of replay(times))expect(d.time).toBe(d.raw);
 }
});
test('Repeated 28/8 bursts converge to 18 ms without losing time or frames',()=>{
 const times=sequence(Array.from({length:40},()=>[28,8]).flat().concat(28));
 const draws=replay(times);
 expect(draws).toHaveLength(times.length);
 expect(draws.at(-1).time).toBe(times.at(-1)[0]);
 for(let i=4;i<draws.length;i++)expect(draws[i].time-draws[i-1].time).toBe(18);
});
test('A newer callback supersedes a pending timer and reset cancels it',()=>{
 let timer=null,now=0;
 const frames=[];
 const pacer=createBurstPacer(t=>frames.push(t),{
  performance:{now:()=>now},setTimeout(fn){timer=fn;return 1;},clearTimeout(){timer=null;}
 });
 for(const t of [0,28,36,64,72])pacer.frame(now=t);
 expect(timer).toBeTruthy();
 pacer.frame(now=79);
 expect(timer).toBeNull();
 expect(frames).toEqual([0,28,36,64,79]);
 for(const t of [107,115,143,151])pacer.frame(now=t);
 expect(timer).toBeTruthy();
 pacer.reset();
 expect(timer).toBeNull();
});

test('Pacing summary distinguishes browser arrivals from game frame starts',()=>{
 const frames=replay(sequence([28,8,28,8,28,8,28])).map(({time,raw})=>({
  time,rafTime:raw,callbackStart:time,cpuMs:7,adaptivePacing:true,position:[0,0,0],camera:[0,0,0]
 }));
 expect(analyzeFrames(frames).pacing).toMatchObject({
  rawOver25:4,startsOver25:2,shortThenLong:1,deferredMs:{count:2,mean:10}
 });
});

// Optional offline replay. Fixed callback arrivals cannot predict driver
// feedback or physical display timing on the machine that made the capture.
if(process.env.PACING_TRACE)test('Replay callback arrivals from local recording',()=>{
 const {frames}=JSON.parse(readFileSync(process.env.PACING_TRACE,'utf8'));
 const base=frames[0].time;
 const trace=frames.map(f=>[(f.rafTime??f.time)-base,f.callbackStart-f.time]);
 for(const late of [0,1,3]){
  const result=replay(trace,late);
  const report={timerLateMs:late,frames:result.length};
  for(const k of ['raw','time']){
   const gaps=result.slice(1).map((d,i)=>d[k]-result[i][k]).sort((a,b)=>a-b);
   expect(gaps[0]).toBeGreaterThan(0);
   report[k]={over25:gaps.filter(g=>g>25).length,under12:gaps.filter(g=>g<12).length,p95:gaps[Math.floor(gaps.length*.95)]};
  }
  console.log(JSON.stringify(report));
 }
});
