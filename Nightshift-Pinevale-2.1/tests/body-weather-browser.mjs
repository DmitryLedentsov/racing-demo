import {chromium} from '@playwright/test';import {spawn} from 'node:child_process';import {copyFileSync} from 'node:fs';
const root=process.env.NIGHTSHIFT_WEB_ROOT||'android/.build/assets/web';copyFileSync('tests/body-weather-browser.html',root+'/body-weather-browser.html');
const server=spawn('python3',['-m','http.server','8078','--bind','127.0.0.1','--directory',process.env.NIGHTSHIFT_WEB_ROOT||'android/.build/assets/web'],{stdio:'ignore'});let browser;
try{
 await new Promise(r=>setTimeout(r,500));
 browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 for(const mode of ['','?node']){
  const page=await browser.newPage({viewport:{width:480,height:270}});
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('pageerror',e.message)});page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log(m.text().slice(0,5000))}});
  await page.goto('http://127.0.0.1:8078/body-weather-browser.html'+mode);
  await page.waitForFunction(()=>window.testSurface,null,{timeout:30000});
  await page.screenshot({path:'../body-weather-'+(mode?'node':'glsl')+'.png'});
  await page.evaluate(()=>{testSurface.surface.amount.set(0,0,0,1);testSurface.render();});
  if(errors.some(e=>!e.includes('404')))throw Error(errors.join('\n'));
  console.log(mode?'TSL WebGL backend OK':'GLSL WebGL OK');
  await page.close();
 }
}finally{await browser?.close();server.kill();}
