import http from 'node:http';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {WorkspaceStore,nextActions} from './backend/store.mjs';
import {createAIEngine} from './backend/ai.mjs';
import {createAgentSDKEngine} from './backend/agent-sdk.mjs';
import {discover} from './backend/discovery.mjs';
import {buildInsights,discoverRecords,exportLeadsCSV} from './backend/insights.mjs';
const base=fileURLToPath(new URL('./dist/',import.meta.url));
const port=Number(process.env.PORT||4185);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('PORT must be 1024-65535');
const data=path.resolve(process.env.GARDEN_DB||fileURLToPath(new URL('./.garden-data/workspace.sqlite',import.meta.url)));
const db=new WorkspaceStore(data), host='127.0.0.1:'+port, origin='http://'+host, token=randomBytes(32).toString('hex');
const ai=process.env.GARDEN_AI_ADAPTER==='direct'?createAIEngine():createAgentSDKEngine();let discoveryBusy=false;
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.ttf':'font/ttf','.txt':'text/plain; charset=utf-8'};
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(value))}
function allowed(req){const h=req.headers;return h.host===host&&(!h.origin||h.origin===origin)&&(!h['sec-fetch-site']||['same-origin','none'].includes(h['sec-fetch-site']))}
function authed(req){const t=req.headers['x-garden-token'];return typeof t==='string'&&/^[a-f0-9]{64}$/.test(t)&&timingSafeEqual(Buffer.from(t),Buffer.from(token))}
function body(req){
 const limit=4*1024*1024, tooLarge=()=>Object.assign(new Error('Workspace exceeds 4 MB.'),{status:413});
 if(Number(req.headers['content-length'])>limit){req.resume();return Promise.reject(tooLarge())}
 return new Promise((resolve,reject)=>{
  let n=0,chunks=[],large=false;
  req.on('data',chunk=>{n+=chunk.length;if(n>limit){large=true;chunks=[]}else if(!large)chunks.push(chunk)});
  req.on('error',reject);
  req.on('end',()=>{if(large){reject(tooLarge());return}try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{reject(new Error('Malformed JSON.'))}});
 });
}
const server=http.createServer(async(req,res)=>{
  let url;try{url=new URL(req.url,origin)}catch{json(res,400,{error:'Invalid URL.'});return}
  // Navigation from e.g. a ChatGPT link can be cross-site; only allow a
  // top-level document navigation to static UI, never to a data/API route.
  const h=req.headers, api=url.pathname.startsWith('/api/'), nav=!api&&url.pathname.match(/^\/(?:app\/?)?$/)&&h.host===host&&url.origin===origin&&req.method==='GET'&&h['sec-fetch-mode']==='navigate'&&h['sec-fetch-dest']==='document'&&!h.origin;
  if(!allowed(req)&&!nav){json(res,403,{error:'Local origin required.'});return}
  if(api){
    if(req.method==='GET'&&url.pathname==='/api/workspace'){json(res,200,{...db.read(),token});return}
    if(req.method==='GET'&&url.pathname==='/api/summary'){json(res,200,db.summary());return}
    if(req.method==='GET'&&url.pathname==='/api/next-actions'){const w=db.read();json(res,200,{revision:w.revision,...nextActions(w.state)});return}
    if(req.method==='GET'&&url.pathname==='/api/ai/status'){json(res,200,await ai.status());return}
    if(req.method==='GET'&&url.pathname==='/api/insights'){
      const w=db.read(),days=Number(url.searchParams.get('days')||30);
      if(![7,30,90].includes(days)){json(res,400,{error:'Choose 7, 30 or 90 days.'});return}
      json(res,200,{revision:w.revision,report:buildInsights(w.state,{days})});return
    }
    if(req.method==='GET'&&url.pathname==='/api/saved-search'){
      const w=db.read();json(res,200,{revision:w.revision,...discoverRecords(w.state,{query:(url.searchParams.get('q')||'').slice(0,120),kind:'all',limit:25})});return
    }
    if(req.method==='GET'&&url.pathname==='/api/leads.csv'){
      res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="garden-leads.csv"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(exportLeadsCSV(db.read().state));return
    }
    if(req.method==='POST'&&['/api/ai/run','/api/discovery'].includes(url.pathname)){
      if(!authed(req)){json(res,403,{error:'Refresh Garden to reconnect.'});return}
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')){json(res,415,{error:'JSON required.'});return}
      let payload;try{payload=await body(req)}catch(e){json(res,e.status||400,{error:e.message});return}
      try{
        if(url.pathname==='/api/ai/run'){
          const w=db.read();if(payload?.revision!==w.revision){json(res,409,{error:'Workspace changed. Reload and retry.'});return}
          const result=await ai.run(payload,w.state);json(res,200,{...result,revision:w.revision});return
        }
        if(discoveryBusy){json(res,429,{error:'A public search is already running.'});return}
        discoveryBusy=true;try{json(res,200,await discover(payload))}finally{discoveryBusy=false};return
      }catch(e){json(res,e.status||500,{error:e.status?e.message:'Garden could not complete this request.'});return}
    }
    if(req.method==='PUT'&&url.pathname==='/api/workspace'){
      if(!authed(req)){json(res,403,{error:'Refresh Garden to reconnect to the local server.'});return}
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')){json(res,415,{error:'JSON required.'});return}
      let payload;try{payload=await body(req)}catch(e){json(res,e.status||400,{error:e.message});return}
      try{const w=db.write(payload.revision,payload.state);if(!w){json(res,409,{error:'Another tab changed the workspace. Copy unsaved edits, then reload.'});return}json(res,200,w)}catch(e){json(res,400,{error:'Invalid workspace data or revision.'})}
      return;
    }
    json(res,404,{error:'Unknown API route.'});return;
  }
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'}).end();return}
  try{
    const relative=decodeURIComponent(url.pathname).replace(/^\/+/, ''), root=path.resolve(base);
    let dest=path.resolve(root,relative);
    if(dest!==root&&!dest.startsWith(root+path.sep)){res.writeHead(403).end();return}
    let info=await stat(dest);if(info.isDirectory()){dest=path.join(dest,'index.html');info=await stat(dest)}
    if(!info.isFile()){res.writeHead(404).end();return}
    res.writeHead(200,{'Content-Type':mime[path.extname(dest)]||'application/octet-stream','Content-Length':info.size,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});
    if(req.method==='HEAD'){res.end();return}createReadStream(dest).pipe(res);
  }catch{res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}).end('Not found')}
});
server.listen(port,'127.0.0.1',()=>console.log('Garden local: '+origin+'/app/'));
for(const event of ['SIGINT','SIGTERM'])process.on(event,()=>server.close(()=>{db.close();process.exit(0)}));
