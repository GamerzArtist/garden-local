import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {get as httpGet} from 'node:http';
import {once} from 'node:events';
import {WorkspaceStore,validateWorkspace} from '../backend/store.mjs';
import {upsertLead,addTask,addCompetitor,updatePreferences,recordProject,createState} from '../dist/app/state.mjs';

test('SQLite persists project + lead + task + competitor across store reopen',()=>{
 const dir=mkdtempSync(join(tmpdir(),'garden-db-')),file=join(dir,'work.sqlite');let db;
 try{db=new WorkspaceStore(file);let s=db.read().state;s=recordProject(s,{name:'New studio',domain:'studio.example',summary:'Tools',audience:'Designers'});s=upsertLead(s,{title:'Independent opportunity',channel:'X',source:'https://example.com/post',notes:'Actual note',draft:'Personal draft',status:'Sent'});s=addTask(s,'Follow up','Outreach');s=addCompetitor(s,'Alternative','alternative.example','Comparison');s=updatePreferences(s,{dailyGoal:5});assert.equal(db.write(0,s).revision,1);assert.equal(db.write(0,s),null);db.close();db=new WorkspaceStore(file);assert.equal(db.read().state.project.name,'New studio');assert.equal(db.read().state.leads[0].title,'Independent opportunity');assert.equal(db.read().state.tasks.at(-1).title,'Follow up');assert.equal(db.read().state.competitors[0].name,'Alternative');assert.equal(db.summary().metrics.sent,1);assert.equal(db.summary().daily.goal,5)}
 finally{db?.close();rmSync(dir,{recursive:true,force:true})}
});
test('strict input boundary rejects invalid records; excludes unknown properties',()=>{const s=createState();s.prefs.dailyGoal=101;assert.throws(()=>validateWorkspace(s));s.prefs.dailyGoal=3;s.leads[0].source='javascript:alert(1)';assert.throws(()=>validateWorkspace(s));s.leads[0].source='';s.leads.push({...s.leads[0]});assert.throws(()=>validateWorkspace(s));s.leads.pop();s.ignored='secret';assert.equal(validateWorkspace(s).ignored,undefined)});
test('HTTP API: real persistence, bad origin, token protection, stale writes and invalid data', async()=>{
 const d=mkdtempSync(join(tmpdir(),'garden-http-')),file=join(d,'work.sqlite');
 const temp=createServer();temp.listen(0,'127.0.0.1');await once(temp,'listening');const port=temp.address().port;await new Promise(r=>temp.close(r));
 const url='http://127.0.0.1:'+port;
 let child;
 async function start(){
  child=spawn(process.execPath,['serve.mjs'],{env:{...process.env,PORT:String(port),GARDEN_DB:file},stdio:['ignore','pipe','pipe']});
  const ready=await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('Server exited')})]);assert.match(String(ready[0]),/Garden local/);
 }
 async function stop(){if(child&&child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit')}}
 try{
  await start();const get=await fetch(url+'/api/workspace');assert.equal(get.status,200);const w=await get.json();
  const put=(payload,headers={})=>fetch(url+'/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json','X-Garden-Token':w.token,...headers},body:JSON.stringify(payload)});
  assert.equal((await fetch(url+'/api/workspace',{headers:{Origin:'https://other.example'}})).status,403);
  assert.equal((await put(w,{'X-Garden-Token':'bad'})).status,403);
  assert.equal((await put(w,{'X-Garden-Token':'é'.repeat(64)})).status,403);
  assert.equal((await put(w,{'X-Garden-Token':''})).status,403);
  assert.equal((await put(w,{Origin:'https://other.example'})).status,403);
  assert.equal((await put({revision:0,state:{}})).status,400);
  assert.equal((await put({revision:0,state:'x'.repeat(4*1024*1024+1)})).status,413);
  const next=upsertLead(w.state,{title:'HTTP persistence test',channel:'Other',source:'',notes:'test',draft:'',status:'Ready'});
  const race=await Promise.all([put({revision:0,state:next}),put({revision:0,state:next})]);assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
  assert.equal((await put({revision:0,state:w.state})).status,409);
  assert.equal((await fetch(url+'/app/')).status,200);
  // Simulate opening the shared app link from an unrelated browser page.
  const navigationStatus=(route,headers)=>new Promise((resolve,reject)=>{const request=httpGet(url+route,{headers},res=>{res.resume();resolve(res.statusCode)});request.on('error',reject)});
  const navigationHeaders={'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};
  assert.equal(await navigationStatus('/app/',navigationHeaders),200);
  assert.equal(await navigationStatus('/api/workspace',navigationHeaders),403);
  assert.equal(await navigationStatus('/app/',{...navigationHeaders,'Sec-Fetch-Dest':'iframe'}),403);
  assert.equal((await fetch(url+'/api/summary').then(r=>r.json())).metrics.opportunities,1);
  const actions=await fetch(url+'/api/next-actions').then(r=>r.json());assert.equal(actions.revision,1);assert.equal(actions.draft.length,1);assert.equal(actions.draft[0].title,'HTTP persistence test');assert.equal(actions.ready.length,0);
  await stop();await start();const reopened=await fetch(url+'/api/workspace').then(r=>r.json());assert.equal(reopened.revision,1);assert.equal(reopened.state.leads[0].title,'HTTP persistence test');assert.notEqual(reopened.token,w.token);
 }finally{await stop();rmSync(d,{recursive:true,force:true})}
});
