import http from 'node:http';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {WorkspaceStore,nextActions} from './backend/store.mjs';
import {createAIEngine,normalizeRequest} from './backend/ai.mjs';
import {AgentRunStore} from './backend/run-store.mjs';
import {auditPublicSite,analyzeHtml,validatePublicHostname} from './backend/site-audit.mjs';
import {AuditStore} from './backend/audit-store.mjs';
import {DiscoveryRoundStore} from './backend/round-store.mjs';
import {saveRoundSelection} from './backend/round-actions.mjs';
import {createAgentSDKEngine} from './backend/agent-sdk.mjs';
import {discover} from './backend/discovery.mjs';
import {buildInsights,discoverRecords,exportLeadsCSV} from './backend/insights.mjs';
const base=fileURLToPath(new URL('./dist/',import.meta.url));
const port=Number(process.env.PORT||4185);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('PORT must be 1024-65535');
const data=path.resolve(process.env.GARDEN_DB||fileURLToPath(new URL('./.garden-data/workspace.sqlite',import.meta.url)));
const db=new WorkspaceStore(data), host='127.0.0.1:'+port, origin='http://'+host, token=randomBytes(32).toString('hex');
const ai=process.env.GARDEN_AI_ADAPTER==='direct'?createAIEngine():createAgentSDKEngine();let discoveryBusy=false,generationBusy=false,auditBusy=false;
const runs=new AgentRunStore(db.db);runs.interruptPending();const audits=new AuditStore(db.db);const rounds=new DiscoveryRoundStore(db.db);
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
    if(url.pathname==='/api/ai/runs'||/^\/api\/ai\/runs\/[a-f0-9-]{36}$/.test(url.pathname)){
      if(!authed(req)){json(res,403,{error:'Refresh Garden to reconnect.'});return}
      try{
        if(req.method==='GET'&&url.pathname==='/api/ai/runs'){
          const limit=Number(url.searchParams.get('limit')||20),offset=Number(url.searchParams.get('offset')||0);json(res,200,runs.list({limit,offset}));return
        }
        if(url.pathname!=='/api/ai/runs'){
          const id=url.pathname.split('/').at(-1);
          if(req.method==='GET'){const run=runs.get(id);json(res,run?200:404,run||{error:'Run not found.'});return}
          if(req.method==='DELETE'){const removed=runs.remove(id);json(res,removed?200:404,removed?{removed:true}:{error:'Run not found.'});return}
        }
        json(res,405,{error:'Method not allowed.'});return
      }catch(e){json(res,e.status||500,{error:e.status?e.message:'History unavailable.'});return}
    }

    if(url.pathname==='/api/research/audits'||/^\/api\/research\/audits\/[a-f0-9-]{36}$/.test(url.pathname)){
      if(!authed(req)){json(res,403,{error:'Refresh Garden to reconnect.'});return}
      try{if(req.method==='GET'&&url.pathname==='/api/research/audits'){json(res,200,{audits:audits.list()});return}
        if(req.method==='DELETE'&&url.pathname!=='/api/research/audits'){const removed=audits.remove(url.pathname.split('/').at(-1));json(res,removed?200:404,removed?{removed:true}:{error:'Audit not found.'});return}
        json(res,405,{error:'Method not allowed.'});return
      }catch(e){json(res,e.status||500,{error:e.status?e.message:'Audit history unavailable.'});return}
    }
    if(url.pathname==='/api/discovery/rounds'||/^\/api\/discovery\/rounds\/[a-f0-9-]{36}(?:\/save)?$/.test(url.pathname)){
      if(!authed(req)){json(res,403,{error:'Refresh Garden to reconnect.'});return}
      try{
        if(req.method==='GET'&&url.pathname==='/api/discovery/rounds'){json(res,200,rounds.list({limit:Number(url.searchParams.get('limit')||12),offset:Number(url.searchParams.get('offset')||0)}));return}
        const parts=url.pathname.split('/'),id=parts[4],save=parts[5]==='save';
        if(req.method==='GET'&&id&&!save){const round=rounds.get(id);json(res,round?200:404,round||{error:'Round not found.'});return}
        if(req.method==='DELETE'&&id&&!save){const removed=rounds.remove(id);json(res,removed?200:404,removed?{removed:true}:{error:'Round not found.'});return}
        if(req.method==='POST'&&id&&save){
          if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')){json(res,415,{error:'JSON required.'});return}
          let payload;try{payload=await body(req)}catch(e){json(res,e.status||400,{error:e.message});return}
          json(res,200,saveRoundSelection(db,rounds,{roundId:id,revision:payload?.revision,canonicalIds:payload?.canonicalIds}));return
        }
        json(res,405,{error:'Method not allowed.'});return
      }catch(e){json(res,e.status||500,{error:e.status?e.message:'Discovery round operation failed.'});return}
    }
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
    if(req.method==='POST'&&['/api/ai/run','/api/discovery','/api/research/audit'].includes(url.pathname)){
      if(!authed(req)){json(res,403,{error:'Refresh Garden to reconnect.'});return}
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')){json(res,415,{error:'JSON required.'});return}
      let payload;try{payload=await body(req)}catch(e){json(res,e.status||400,{error:e.message});return}
      try{
        if(url.pathname==='/api/ai/run'){
          const w=db.read();if(payload?.revision!==w.revision){json(res,409,{error:'Workspace changed. Reload and retry.'});return}
          if(generationBusy){json(res,429,{error:'An AI workflow is already running.'});return}
          normalizeRequest(payload,w.state);
          const run=runs.start({kind:payload.kind,prompt:payload.prompt||'',sourceRevision:w.revision,leadId:payload.kind==='draft'?payload.leadId:null});
          generationBusy=true;
          try{
            const result=await ai.run(payload,w.state);
            if(!runs.finishSuccess(run.id,result))throw Error('Run could not be persisted.');
            json(res,200,{...result,revision:w.revision,runId:run.id});return
          }catch(e){runs.finishFailure(run.id,{error:e.status?e.message:'Local AI run failed.'});throw e}finally{generationBusy=false}
        }
        if(url.pathname==='/api/research/audit'){
          if(auditBusy){json(res,429,{error:'A site audit is already running.'});return}
          if(!payload||!['public','html'].includes(payload.mode)){json(res,400,{error:'Choose public HTTPS or pasted HTML mode.'});return}
          let url=null;
          try{if(payload.url||payload.mode==='public')url=validatePublicHostname(payload.url).href;if(payload.mode==='html'&&(typeof payload.html!=='string'||Buffer.byteLength(payload.html)>512*1024||!payload.html.trim()))throw Error('Provide up to 512 KiB of static HTML.');}
          catch(e){json(res,400,{error:e.message});return}
          auditBusy=true;try{
            let report;try{report=payload.mode==='public'?await auditPublicSite(url):analyzeHtml(payload.html,{url})}
            catch(e){json(res,502,{error:e.message});return}
            json(res,200,audits.save(report));return
          }finally{auditBusy=false}
        }
        if(discoveryBusy){json(res,429,{error:'A public search is already running.'});return}
        if(rounds.list({limit:1,offset:0}).total>=rounds.maxRounds){json(res,409,{error:'Round history is full. Remove an old round before searching.'});return}
        discoveryBusy=true;try{
          const response=await discover(payload),round=rounds.create(response,{workspaceRevision:db.read().revision});
          json(res,200,{...response,items:round.items,round});
        }finally{discoveryBusy=false};return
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
