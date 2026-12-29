import test from 'node:test';
import assert from 'node:assert/strict';
import {timingStats,beginComparison,playComparison} from '../vale-compare.js';

test('comparison replays identical steps across reloads, omits warmup and returns to selected mode',async()=>{
 const nodes=new Map();
 function get(id){
  if(!nodes.has(id))nodes.set(id,{hidden:true});
  return nodes.get(id);
 }
 const rows=[],steps=[],storage=new Map();
 let t=0,url=new URL('http://localhost/?map=vale&lighting=standard');
 const initial=url.href;
 const navigate=v=>url=new URL(v);
 const globals={document:{getElementById:get,addEventListener(){}},window:{addEventListener(){}},
  location:{get href(){return url.href;},get search(){return url.search;},replace:navigate,assign:navigate},
  sessionStorage:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)},requestAnimationFrame:cb=>cb(t+=20)};
 Object.assign(globalThis,globals);
 get('compareResults').tBodies=[{insertRow(){const row=[];rows.push(row);return {insertCell(){const cell={};row.push(cell);return cell;}};}}];
 try{
  beginComparison();
  for(const mode of ['dynamic','standard','high']){
   assert.equal(url.searchParams.get('lighting'),mode);
   const sequence=[];steps.push(sequence);
   const gl={isContextLost:()=>false,getExtension:()=>mode==='high'?{}:null,
    createQuery:()=>({}),beginQuery(){},endQuery(){},deleteQuery(){},getParameter:()=>false,
    QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,getQueryParameter:(_,q)=>q===1?true:8300000};
   await playComparison({track:{bake:{stats:{probes:3}}},graphics:{info:{renderWidth:1920,renderHeight:1080}},
    renderer:{getContext:()=>gl,info:{programs:[]}},
    review:{pause(){},reset:z=>sequence.push(z),setSpeed(){},advance:n=>sequence.push(n)}},mode);
  }
  assert.deepEqual(steps[0],steps[1]);assert.deepEqual(steps[1],steps[2]);
  assert.equal(steps[0].length,4*86);
  assert.equal(rows.length,3);assert.equal(rows[2][1].textContent,'50.0');
  assert.equal(rows[1][2].textContent,'+0.0%');
  assert.equal(rows[1][5].textContent,'—');
  assert.equal(rows[2][5].textContent,'8.30');
  get('compareExit').onclick();assert.equal(url.href,initial);
  assert.equal(timingStats([...Array(98).fill(12),35,200]).p99,35);
 }finally{for(const key of Object.keys(globals))delete globalThis[key];}
});
