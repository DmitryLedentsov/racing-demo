import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const web=process.env.NIGHTSHIFT_WEB_ROOT||'android/.build/assets/web',port=18746;
const server=spawn('python3',['-m','http.server',String(port),'--bind','127.0.0.1','--directory',web],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch('http://127.0.0.1:'+port+'/index.html')).ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:480,height:270}});
 // Software-rendered CI: select the existing lightweight preset and pause
 // the review loop before the first full terrain frame; the garage still
 // exercises the real model-load/reset/classify path.
 await page.addInitScript(()=>{
  localStorage.setItem('nightshift-graphics-v1-pc',JSON.stringify({name:'ultralow'}));
  let ns;Object.defineProperty(window,'nightshift',{configurable:true,get:()=>ns,set:v=>{ns=v;queueMicrotask(()=>v.review?.pause());}});
 });
 page.on('pageerror',e=>console.error('PAGE',e.message));
 page.on('console',m=>{if(m.type()==='error')console.error('CONSOLE',m.text().slice(0,1000));});
 await page.goto('http://127.0.0.1:'+port+'/index.html?review=1');
 await page.waitForFunction(()=>window.nightshift&&document.querySelector('#loading').hidden,null,{timeout:120000});
 await page.evaluate(()=>window.nightshift.review.pause());
 await page.evaluate(()=>{document.querySelector('#settings').click();document.querySelector('#tab-game').click();});
 await page.waitForFunction(()=>document.querySelector('#carList').options.length===15,null,{timeout:30000});
 const models=[['lada-niva/model.fbx','niva',1210],['3d-model-supercar-gt/GT.fbx','supercarGT',1538],['retro','retro',960],['impala','impala',1629]];
 for(const [id,profile,mass] of models){
  await page.locator('#carList').selectOption(id);
  await page.waitForFunction(profile=>window.nightshift.vehicle.profile===profile&&!document.querySelector('#carList').disabled,profile,{timeout:120000});
  const result=await page.evaluate(()=>({profile:window.nightshift.vehicle.profile,mass:window.nightshift.vehicle.body.mass(),status:document.querySelector('#modelStatus').textContent,wheels:window.nightshift.car.assetInfo.wheels}));
  assert.equal(result.profile,profile);assert.ok(Math.abs(result.mass-mass)<.01);assert.equal(result.wheels,4);
  console.log(id,result);
 }
}finally{await browser?.close();server.kill();}
