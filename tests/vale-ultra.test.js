import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

test('Ultra contains fractional sun coverage and two-channel ambient data in all sectors',()=>{
 for(const [name,stride] of [['sun',1024*2048],['ambient',256*512*2]]){
  const bytes=gunzipSync(readFileSync(new URL('../assets/vale/ultra-'+name+'.bin',import.meta.url)));
  assert.equal(bytes.length,82*stride);
  for(let i=0;i<82;i++){
   const sector=bytes.subarray(i*stride,(i+1)*stride);
   if(name==='sun'){
    assert.ok(sector.includes(0)&&sector.includes(255));
    assert.ok(sector.some(v=>v>20&&v<235));
   }else{
    assert.ok(sector.some((v,j)=>!(j%2)&&v<180));
    assert.ok(sector.some((v,j)=>j%2&&v>0));
   }
  }
 }
});
