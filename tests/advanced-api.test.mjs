import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {spawn} from 'node:child_process';import {once} from 'node:events';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
test('advanced HTTP endpoints persist actual local-run fixture records and HTML audits across restart',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'garden-advanced-')),file=join(dir,'w.sqlite');
 const model=http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url==='/v1/models')res.end(JSON.stringify({data:[{id:'fixture-local'}]}));else if(req.url==='/v1/chat/completions'){req.resume();req.on('end',()=>res.end(JSON.stringify({choices:[{message:{content:'Synthetic fixture answer'}}]})))}else{res.statusCode=404;res.end('{}')}});
 model.listen(0,'127.0.0.1');await once(model,'listening');let server;
 async function start(){const reserve=http.createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=reserve.address().port;await new Promise(r=>reserve.close(r));server=spawn(process.execPath,['serve.mjs'],{env:{...process.env,PORT:String(port),GARDEN_DB:file,GARDEN_AI_ADAPTER:'direct',GARDEN_AI_PORT:String(model.address().port),GARDEN_AI_MODEL:'fixture-local'},stdio:['ignore','pipe','pipe']});await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Garden exited')})]);return 'http://127.0.0.1:'+port}
 async function stop(){if(server&&server.exitCode===null&&server.signalCode===null){server.kill();await once(server,'exit')}}
 try{let url=await start();let workspace=await fetch(url+'/api/workspace').then(r=>r.json());let h={'Content-Type':'application/json','X-Garden-Token':workspace.token};let post=(endpoint,body,headers=h)=>fetch(url+endpoint,{method:'POST',headers,body:JSON.stringify(body)});
 assert.equal((await fetch(url+'/api/ai/runs')).status,403);
 let denied=await post('/api/ai/run',{kind:'assistant',prompt:'Synthetic prompt',revision:1});assert.equal(denied.status,409);
 let generated=await post('/api/ai/run',{kind:'assistant',prompt:'Synthetic prompt',revision:0});assert.equal(generated.status,200);const g=await generated.json();assert.equal(g.text,'Synthetic fixture answer');assert.ok(g.runId);
 let list=await fetch(url+'/api/ai/runs',{headers:h}).then(r=>r.json());assert.equal(list.total,1);assert.equal(list.runs[0].status,'succeeded');assert.equal(list.runs[0].prompt,'Synthetic prompt');
 assert.equal((await post('/api/research/audit',{mode:'public',url:'http://127.0.0.1/private'})).status,400);
 let a=await post('/api/research/audit',{mode:'html',html:'<html><head><title>School planning</title></head><body><h1>Teacher</h1></body></html>'});assert.equal(a.status,200);const saved=await a.json();assert.equal(saved.report.title,'School planning');
 await stop();url=await start();workspace=await fetch(url+'/api/workspace').then(r=>r.json());h={'Content-Type':'application/json','X-Garden-Token':workspace.token};
 let loaded=await fetch(url+'/api/ai/runs/'+g.runId,{headers:h}).then(r=>r.json());assert.equal(loaded.result,'Synthetic fixture answer');
 let audits=await fetch(url+'/api/research/audits',{headers:h}).then(r=>r.json());assert.equal(audits.audits[0].report.h1[0],'Teacher');assert.equal(audits.audits[0].id,saved.id);
 assert.equal((await fetch(url+'/api/ai/runs/'+g.runId,{method:'DELETE'})).status,403);
 assert.equal((await fetch(url+'/api/ai/runs/'+g.runId,{method:'DELETE',headers:h})).status,200);
 assert.equal((await fetch(url+'/api/research/audits/'+saved.id,{method:'DELETE',headers:h})).status,200);
 }finally{await stop();await new Promise(r=>model.close(r));rmSync(dir,{recursive:true,force:true})}
});
