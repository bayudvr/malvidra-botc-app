import http from 'node:http';
import path from 'node:path';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import worker,{Room} from './worker.js';
const root=path.resolve('public'), dir=path.resolve('.local-data');
await mkdir(dir,{recursive:true});
class Storage {
  constructor(file){this.file=file;this.queue=Promise.resolve();}
  async get(){try{return JSON.parse(await readFile(this.file,'utf8'));}catch(e){if(e.code==='ENOENT')return undefined;throw e;}}
  async put(_,state){const tmp=this.file+'.tmp';await writeFile(tmp,JSON.stringify(state),{mode:0o600});await rename(tmp,this.file);}
  transaction(fn){const p=this.queue.then(()=>fn(this));this.queue=p.catch(()=>{});return p;}
}
const rooms=new Map();
const env={ROOMS:{idFromName:c=>c,get(c){if(!rooms.has(c))rooms.set(c,new Room({storage:new Storage(path.join(dir,c+'.json'))}));return rooms.get(c);}},
 ASSETS:{async fetch(req){
  const u=new URL(req.url),p=path.resolve(root,'.'+decodeURIComponent(u.pathname==='/'?'/index.html':u.pathname));
  if(!p.startsWith(root+path.sep))return new Response('Not found',{status:404});
  try {const data=await readFile(p),ext=path.extname(p);
  const contentType={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.json':'application/json'}[ext]||'application/octet-stream';
  return new Response(data,{headers:{'Content-Type':contentType,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});}
  catch{return new Response('Not found',{status:404});}
 }}};
const server=http.createServer(async(req,res)=>{
 try {
  const chunks=[];let n=0;
  for await(const chunk of req){n+=chunk.length;if(n>65536){res.writeHead(413);res.end('Too large');return;}chunks.push(chunk);}
  const url=new URL(req.url,'http://'+(req.headers.host||'localhost'));
  const request=new Request(url,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});
  const response=await worker.fetch(request,env);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){res.writeHead(500);res.end('Local server error');}
});
server.listen(Number(process.env.PORT)||8787,'0.0.0.0',()=>console.log('Malvidra Grimoire at http://localhost:'+(process.env.PORT||8787)));
