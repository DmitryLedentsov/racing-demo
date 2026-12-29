import {chromium} from 'playwright';
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
const root=path.resolve('.');
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader',...(process.env.CHROMIUM_PATH?['--single-process','--no-zygote','--disable-gpu-sandbox','--disable-crash-reporter']:[])]});
const page=await browser.newPage({viewport:{width:760,height:500}});
await page.route('http://game.test/**',async route=>{
 const pathname=decodeURIComponent(new URL(route.request().url()).pathname),file=path.resolve(root,'.'+pathname);
 if(!file.startsWith(root+path.sep))return route.fulfill({status:403,body:'Forbidden'});
 try{const b=await fs.readFile(file);const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.ogg':'audio/ogg','.wav':'audio/wav'};await route.fulfill({status:200,body:b,contentType:types[path.extname(file)]||'application/octet-stream'});}
 catch{await route.fulfill({status:404,body:'Not found'});}
});
const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});
try{
 await page.goto('http://game.test/tests/car-assets-browser.html');await page.waitForFunction(()=>window.ready,null,{timeout:60000});
 const models=await page.evaluate(()=>window.modelNames),records=[];
 for(const id of models){
  const row=await page.evaluate(id=>window.inspectModel(id,false),id);
  assert.equal(row.wheelCount,4);assert.ok(row.hullInfo,id+' must have a valid convex hull');
  assert.ok(row.geometry.hull.length>=12&&row.geometry.hull.length<=1200);
  assert.ok(row.geometry.hull.every(Number.isFinite));
  const info=row.hullInfo,wheelBottom=row.geometry.wheels.reduce((v,w)=>Math.min(v,w.y-row.geometry.rest+row.mass*9.81/(4*22500)-row.geometry.radius),Infinity);
  assert.ok(info.min[1]>wheelBottom-.03,id+' underbody should not be below tires');
  console.log(id,'points',row.geometry.hull.length/3,'min',info.min.map(x=>+x.toFixed(3)),'max',info.max.map(x=>+x.toFixed(3)));
  records.push({id,profile:row.profile,geometry:row.geometry,hullInfo:info,dimensions:row.dimensions});
 }
 assert.equal(records.length,models.length);assert.deepEqual(errors,[]);
 if(process.env.HULL_OUTPUT)await fs.writeFile(process.env.HULL_OUTPUT,JSON.stringify(records,null,2));
 console.log('PASS imported models',records.length);
}finally{await browser.close();}
