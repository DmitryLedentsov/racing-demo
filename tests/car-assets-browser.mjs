// Run from the repository root with npm ci and Chromium installed.
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const port=18745,server=spawn('python3',['-m','http.server',String(port),'--bind','127.0.0.1'],{stdio:'ignore'});
const out=process.env.CAR_AUDIT_OUTPUT??'car-assets-audit';
let browser;
try{
 for(let i=0;i<50;i++){try{if((await fetch('http://127.0.0.1:'+port+'/tests/car-assets-browser.html')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:760,height:500}});
 page.on('pageerror',err=>console.error('PAGE',err.message));page.on('console',msg=>{if(msg.type()==='error')console.error('CONSOLE',msg.text().slice(0,2000));});
 await page.goto('http://127.0.0.1:'+port+'/tests/car-assets-browser.html');await page.waitForFunction(()=>window.ready,null,{timeout:60000});
 const models=await page.evaluate(()=>window.modelNames);
 const rows=[];
 await mkdir(out,{recursive:true});
 for(const id of models){
  try{
   const row=await page.evaluate(id=>window.inspectModel(id),id);rows.push(row);
   await page.screenshot({path:out+'/'+id.replace(/[^\w.-]+/g,'_')+'.png'});
   console.log(id, row.profile,row.wheelCount,row.missingFiles, row.mats.filter(m=>m.map).length+'/'+row.mats.length);
  }catch(e){rows.push({id,error:String(e)});console.error(id,e);}
 }
 await writeFile(out+'/models.json',JSON.stringify(rows,null,2));
 assert.equal(rows.length,models.length);
 assert.ok(rows.every(r=>!r.error&&r.wheelCount===4&&r.profile),'Every model must load with four wheels and a physics profile');
 for(const row of rows)assert.ok(row.mats.every(m=>!m.map||m.uv),row.id+' textured mesh requires UVs');
 const byId=fragment=>rows.find(r=>r.id.includes(fragment)),material=(row,fragment)=>row.mats.find(m=>m.name.endsWith(fragment));
 const niva=byId('lada-niva_20К/model.fbx'),subaru=byId('Subaru Impreza Free.fbx'),toyama=byId('Toyama.fbx');
 assert.ok(material(niva,'niva_bodyshell').map&&material(niva,'niva_bodyshell').normal&&material(niva,'niva_bodyshell').ao);
 assert.ok(material(subaru,'livery').map&&material(subaru,'livery').roughness&&material(subaru,'livery').emit);
 assert.ok(material(toyama,'Body_Paint').map&&material(toyama,'Body_Paint').normal&&material(toyama,'Body_Paint').metalness);
 assert.notEqual(material(toyama,'Body_Paint').color,'ffffff');
 for(const row of rows.filter(r=>r.id.includes('Lada_2107.blend-batch'))){
  const tire=material(row,'NG.001');assert.ok(tire.map&&tire.normal&&tire.roughness&&tire.cutout>0);
 }
 assert.equal(material(byId('/GT.fbx'),'cromo').map,false);
 assert.deepEqual(byId('delthf/delthf.fbx').missingFiles,['reflections_1_env.jpg','ucb_bottom_height.jpg']);
 assert.deepEqual(byId('SIWRX2004').missingFiles,['lines (nrml).png']);
 assert.ok(rows.every(r=>!r.mats.some(m=>!m.name&&/^(Headlights|Brakelights)$/.test(m.mesh))),'do not add floating fake lenses');
}finally{await browser?.close();server.kill();}
