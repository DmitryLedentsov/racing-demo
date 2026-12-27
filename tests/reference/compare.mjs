import assert from 'node:assert/strict';
export function compare(actual,expected,path='trace'){
 if(typeof expected==='number'){
  assert.ok(Number.isFinite(actual),`${path}: non-finite value`);
  assert.ok(Math.abs(actual-expected)<=1e-5+Math.abs(expected)*1e-5,`${path}: ${actual} != ${expected}`);
 }else if(expected!==null&&typeof expected==='object'){
  assert.ok(actual!==null&&typeof actual==='object',path);
  assert.deepEqual(Object.keys(actual),Object.keys(expected),path);
  for(const key of Object.keys(expected))compare(actual[key],expected[key],`${path}.${key}`);
 }else assert.equal(actual,expected,path);
}
