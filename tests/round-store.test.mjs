import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DiscoveryRoundStore} from '../backend/round-store.mjs';
const retrieved='2026-12-29T12:00:00.000Z';
const hnItem={id:'123',kind:'discussion',title:'Public conversation',channel:'Hacker News',
 source:'https://news.ycombinator.com/item?id=123',notes:'12 comments',date:'2026-12-29'};
const base={source:'hn',query:'teacher planner',incomplete:false,items:[hnItem]};
function history(t,opts){const db=new DatabaseSync(':memory:');t.after(()=>db.close());return new DiscoveryRoundStore(db,opts)}
test('rounds persist only whitelisted canonical public fields and timestamps',t=>{
 const h=history(t);
 const round=h.create({...base,rawHTML:'SECRET PAGE',credentials:'PRIVATE TOKEN',
   items:[{...hnItem,raw:'PRIVATE RAW',ownerEmail:'PRIVATE ADDRESS'}]},
   {workspaceRevision:7,selectedCanonicalIds:['hn:123'],fetchedAt:retrieved});
 assert.equal(round.source,'hn');assert.equal(round.incomplete,false);assert.equal(round.workspaceRevision,7);
 assert.equal(round.fetchedAt,retrieved);assert.deepEqual(round.selectedCanonicalIds,['hn:123']);
 assert.deepEqual(round.items,[{...hnItem,canonicalId:'hn:123'}]);
 assert.doesNotMatch(JSON.stringify(h.list()),/SECRET PAGE|PRIVATE TOKEN|PRIVATE RAW|PRIVATE ADDRESS/);
 assert.equal(h.get(round.id).items[0].source,hnItem.source);
});
test('four supported source types retain canonical URLs, kind and ID namespace',t=>{
 const h=history(t);
 const templates=[
  ['github','discussion','https://github.com/owner/repo/issues/17','2026-12-29'],
  ['github-users','creator','https://github.com/owner',''],
  ['github-repos','repository','https://github.com/owner/repo','2026-12-29']
 ];
 for(const [source,kind,url,date] of templates){
   const item={id:'99',kind,channel:'GitHub',source:url,title:'Public result',notes:'Public context',date};
   const r=h.create({source,query:'teacher planner',incomplete:true,items:[item]});
   assert.equal(r.incomplete,true);assert.equal(r.items[0].canonicalId,source+':99');
 }
 assert.equal(h.list().total,3);
});
test('rejects unknown sources, unsafe links, mismatched kinds/IDs and invalid dates',t=>{
 const h=history(t);
 const invalid=[
  {...base,source:'other'}, {...base,query:'x'}, {...base,incomplete:'false'},
  {...base,items:[{...hnItem,id:'not numeric'}]},
  {...base,items:[{...hnItem,source:'https://news.ycombinator.com/item?id=999'}]},
  {...base,items:[{...hnItem,source:'https://news.ycombinator.com/item?id=123&tracking=1'}]},
  {...base,items:[{...hnItem,kind:'creator'}]},
  {...base,items:[{...hnItem,date:'2026-02-30'}]},
  {...base,items:[{...hnItem,notes:'x'.repeat(1001)}]},
  {...base,items:[hnItem,hnItem]}, {...base,items:Array(13).fill(hnItem)},
  {source:'github-repos',query:'test',incomplete:false,
    items:[{id:'1',kind:'repository',channel:'GitHub',source:'https://github.com/owner/../secret',title:'Bad',notes:'',date:''}]},
  {source:'github-users',query:'test',incomplete:false,
    items:[{id:'1',kind:'creator',channel:'GitHub',source:'https://github.com@evil.example/owner',title:'Bad',notes:'',date:''}]}
 ];
 for(const bad of invalid)assert.throws(()=>h.create(bad),e=>e.status===400);
 assert.equal(h.list().total,0);
 assert.throws(()=>h.create(base,{workspaceRevision:-1}),e=>e.status===400);
 assert.throws(()=>h.create(base,{fetchedAt:'2026-02-30T12:00:00Z'}),e=>e.status===400);
});
test('selection only accepts this round IDs; revisions are updated explicitly',t=>{
 const h=history(t),round=h.create(base,{workspaceRevision:6});
 assert.throws(()=>h.setSelection(round.id,{selectedCanonicalIds:['github:123']}),e=>e.status===400);
 assert.throws(()=>h.setSelection(round.id,{selectedCanonicalIds:['hn:123','hn:123']}),e=>e.status===400);
 const selected=h.setSelection(round.id,{selectedCanonicalIds:['hn:123'],workspaceRevision:7});
 assert.equal(selected.workspaceRevision,7);assert.deepEqual(selected.selectedCanonicalIds,['hn:123']);
 const cleared=h.setSelection(round.id,{selectedCanonicalIds:[]});
 assert.equal(cleared.workspaceRevision,7);assert.deepEqual(cleared.selectedCanonicalIds,[]);
 assert.equal(h.setSelection('missing',{selectedCanonicalIds:[]}),null);
 assert.throws(()=>h.create(base,{selectedCanonicalIds:['hn:999']}),e=>e.status===400);
 assert.throws(()=>h.setSelection(round.id,{}),e=>e.status===400);
});
test('rounds persist across SQLite reopen, newest-first pages and deletion',t=>{
 const dir=mkdtempSync(join(tmpdir(),'garden-rounds-')),path=join(dir,'db.sqlite');let db;
 t.after(()=>{try{db?.close()}finally{rmSync(dir,{recursive:true,force:true})}});
 db=new DatabaseSync(path);let h=new DiscoveryRoundStore(db);
 const first=h.create(base),second=h.create({...base,query:'another query',items:[]});
 db.close();db=new DatabaseSync(path);h=new DiscoveryRoundStore(db);
 assert.deepEqual(h.list({limit:1}).rounds.map(r=>r.id),[second.id]);
 assert.equal(h.list({limit:1,offset:1}).rounds[0].id,first.id);
 assert.equal(h.list().total,2);assert.equal(h.remove(first.id),true);
 assert.equal(h.remove(first.id),false);assert.equal(h.get(first.id),null);
 assert.throws(()=>h.list({limit:51}),e=>e.status===400);
});
test('round cap is explicit, never silently evicts current history',t=>{
 const h=history(t,{maxRounds:2}),a=h.create(base),b=h.create(base);
 assert.throws(()=>h.create(base),e=>e.status===409);
 assert.equal(h.list().total,2);assert.ok(h.get(a.id));assert.ok(h.get(b.id));
 h.remove(a.id);assert.ok(h.create(base));
});
