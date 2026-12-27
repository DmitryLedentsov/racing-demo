// Range-capable static server for browser regression. Mirrors the media
// behaviour of a static CDN instead of Python http.server's streaming-only Ogg.
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {stat,readdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
const root=resolve(process.cwd());
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.ogg':'audio/ogg','.wav':'audio/wav','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.wasm':'application/wasm'};
createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(path!==root&&!path.startsWith(root+sep)){res.writeHead(403).end();return;}
  let file=path,info=await stat(file);
  if(info.isDirectory()){
   const index=resolve(file,'index.html');
   try{info=await stat(index);file=index;}catch{
    const entries=await readdir(file,{withFileTypes:true});
    const html='<!doctype html><meta charset="utf-8">'+entries.map(e=>{const name=encodeURIComponent(e.name)+(e.isDirectory()?'/':'');return '<a href="'+name+'">'+name+'</a>\n';}).join('');
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':Buffer.byteLength(html)}).end(html);return;
   }
  }
  if(!info.isFile()){res.writeHead(404).end();return;}
  const size=info.size,headers={'Content-Type':types[extname(file)]||'application/octet-stream','Accept-Ranges':'bytes','Cache-Control':'no-store'};
  let start=0,end=size-1,status=200;
  if(req.headers.range){
   const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
   if(!match||(!match[1]&&!match[2])){res.writeHead(416,{'Content-Range':'bytes */'+size}).end();return;}
   if(match[1]){start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
   else start=Math.max(0,size-Number(match[2]));
   if(start>end||start>=size){res.writeHead(416,{'Content-Range':'bytes */'+size}).end();return;}
   status=206;headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
  }
  headers['Content-Length']=Math.max(0,end-start+1);res.writeHead(status,headers);
  if(req.method==='HEAD'||!size){res.end();return;}
  createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);
 }catch{console.error('Static server 404',req.url);if(!res.headersSent)res.writeHead(404);res.end();}
}).listen(Number(process.argv[2]||8070),'127.0.0.1');
