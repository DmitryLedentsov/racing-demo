import {chromium} from '@playwright/test';import {spawn} from 'node:child_process';
const web=process.env.NIGHTSHIFT_WEB_ROOT||'android/.build/assets/web';
const server=spawn('python3',['-m','http.server','8077','--bind','127.0.0.1','--directory',web],{stdio:'ignore'});let browser;
try{
 await new Promise(r=>setTimeout(r,500));browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
 const page=await browser.newPage({viewport:{width:480,height:270}});
 await page.addInitScript(()=>Object.defineProperty(navigator,'getGamepads',{value:()=>[]}));
 const external=[];await page.route('**/*',route=>{if(route.request().url().startsWith('http://127.0.0.1:8077/'))return route.continue();external.push(route.request().url());return route.abort();});
 page.on('pageerror',e=>console.log('pageerror',e.message));
 page.on('console',m=>{if(m.type()==='error')console.log('error',m.text().slice(0,2000));});
 await page.goto('http://127.0.0.1:8077/?physics=worker');
 await page.waitForFunction(()=>window.nightshift?.physicsMode?.()==='worker'&&document.querySelector('#loading').hidden,null,{timeout:120000});
 const data=await page.evaluate(()=>({mode:nightshift.physicsMode(),status:document.querySelector('#physicsStatus').textContent,resources:nightshift.resources()}));
 console.log('Offline physics worker',JSON.stringify(data).slice(0,1500),'external requests:',external.length);
 if(external.length)throw Error('Unexpected external request');
}finally{await browser?.close();server.kill();}
