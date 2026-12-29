import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AgentRunStore} from '../backend/run-store.mjs';
const base={kind:'assistant',prompt:'What next?',sourceRevision:4};
const result={text:'Review the outreach plan.',model:'local-fixture',provider:'llama.cpp',adapter:'openai-agents-sdk'};
function history(t,opts){const db=new DatabaseSync(':memory:');t.after(()=>db.close());return new AgentRunStore(db,opts)}
test('history shares SQLite connection and persists only explicit visible fields',t=>{
  const h=history(t);
  const input={...base,leadId:'lead123',hiddenSystemPrompt:'REMEMBER THIS',workspace:{secret:'do not store'}};
  const pending=h.start(input);
  assert.equal(pending.status,'pending');assert.equal(pending.prompt,base.prompt);
  assert.equal(pending.sourceRevision,4);assert.equal(pending.leadId,'lead123');
  assert.equal(pending.finishedAt,null);assert.equal(pending.result,null);
  const done=h.finishSuccess(pending.id,{...result,hiddenThought:'do not store'});
  assert.equal(done.status,'succeeded');assert.equal(done.result,result.text);assert.equal(done.adapter,result.adapter);
  assert.match(done.finishedAt,/^\d{4}-\d{2}-\d{2}T/);
  assert.equal(h.get(pending.id).result,result.text);
  assert.doesNotMatch(JSON.stringify(h.list()),/REMEMBER THIS|do not store|hiddenThought|hiddenSystemPrompt/);
  assert.equal(h.finishSuccess(pending.id,result),null);
  assert.equal(h.finishFailure(pending.id,{error:'late failure'}),null);
  assert.equal(h.get(pending.id).status,'succeeded');
});
test('startup interruption marks unfinished run only, persists across restart',t=>{
  const dir=mkdtempSync(join(tmpdir(),'garden-run-store-'));const path=join(dir,'db.sqlite');let db;
  t.after(()=>{try{db?.close()}finally{rmSync(dir,{recursive:true,force:true})}});
  db=new DatabaseSync(path);
  let h=new AgentRunStore(db);
  const first=h.start(base),second=h.start({...base,kind:'strategy',prompt:''});
  h.finishSuccess(first.id,result);
  db.close();db=new DatabaseSync(path);h=new AgentRunStore(db);
  assert.equal(h.interruptPending(),1);assert.equal(h.interruptPending(),0);
  assert.equal(h.get(first.id).status,'succeeded');
  const recovered=h.get(second.id);assert.equal(recovered.status,'interrupted');
  assert.match(recovered.error,/restarted/);assert.ok(recovered.finishedAt);
  assert.equal(h.finishSuccess(second.id,result),null);
});
test('list pages and guarded deletion preserve pending runs',t=>{
  const h=history(t);
  const first=h.start(base),second=h.start({...base,prompt:'Second request'}),third=h.start({...base,prompt:'Third request'});
  assert.equal(h.list({limit:2}).total,3);
  assert.deepEqual(h.list({limit:2}).runs.map(r=>r.id),[third.id,second.id]);
  assert.deepEqual(h.list({limit:2,offset:2}).runs.map(r=>r.id),[first.id]);
  assert.throws(()=>h.remove(first.id),e=>e.status===409);
  assert.ok(h.get(first.id));
  h.finishFailure(second.id,{error:'x'.repeat(900)});
  assert.equal(h.get(second.id).error.length,500);
  assert.equal(h.get(second.id).status,'failed');
  assert.equal(h.remove(second.id),true);
  assert.equal(h.remove(second.id),false);
  assert.equal(h.get(second.id),null);
});
test('invalid payloads and oversized results fail without changing history',t=>{
  const h=history(t);
  for(const bad of [null,{...base,kind:'fake'},{...base,sourceRevision:-1},
    {...base,prompt:' '},{...base,prompt:'x'.repeat(1601)},
    {...base,kind:'draft',leadId:null},{...base,leadId:'x'.repeat(129)}]){
    assert.throws(()=>h.start(bad),e=>e.status===400);
  }
  assert.equal(h.list().total,0);
  const r=h.start(base);
  assert.throws(()=>h.finishSuccess(r.id,{...result,text:'x'.repeat(8001)}),e=>e.status===400);
  assert.equal(h.get(r.id).status,'pending');
  assert.throws(()=>h.list({limit:51}),e=>e.status===400);
  assert.equal(h.finishFailure(r.id,{error:new Error('should not be saved')} ).error,'Local AI run failed.');
});
test('history limit is explicit rather than silently discarding runs',t=>{
  const h=history(t,{maxRuns:2});
  const a=h.start(base),b=h.start(base);h.finishSuccess(a.id,result);
  assert.throws(()=>h.start(base),e=>e.status===409);
  assert.equal(h.list().total,2);
  assert.equal(h.remove(a.id),true);
  assert.equal(h.start(base).status,'pending');
  assert.ok(h.get(b.id));
});
