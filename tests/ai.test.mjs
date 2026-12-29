import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {createAIEngine} from '../backend/ai.mjs';
const workspace={
  project:{name:'Garden test',domain:'example.com',summary:'A planning tool',audience:'Founders'},
  prefs:{dailyGoal:3},leads:[
    {id:'actual',title:'Founder question',channel:'Forum',status:'New',source:'https://example.com/topic',notes:'Needs useful tips',draft:'',sample:false},
    {id:'example',title:'Synthetic sample',notes:'Never included',sample:true}
  ],tasks:[{title:'Review draft',category:'Lead',done:false}],competitors:[]
};
async function fixture(t,handler){
  const server=http.createServer(handler);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
  return createAIEngine({port:server.address().port,model:'',key:'',timeoutMs:4000});
}
const json=(res,data,status=200)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data));
const read=async(req)=>{let raw='';for await(const part of req)raw+=part;return JSON.parse(raw)};
test('local model discovery and genuine OpenAI-compatible requests, bound context, result shape',async t=>{
  const calls=[];
  const engine=await fixture(t,async(req,res)=>{
    if(req.url==='/v1/models')return json(res,{data:[{id:'fixture-model'}]});
    if(req.url==='/v1/chat/completions'){
      calls.push(await read(req));return json(res,{choices:[{message:{content:'Test fixture response'}}]});
    }
    json(res,{},404);
  });
  assert.deepEqual(await engine.status(),{ready:true,provider:'llama.cpp',model:'fixture-model',busy:false});
  const answer=await engine.run({kind:'draft',leadId:'actual'},workspace);
  assert.deepEqual(answer,{kind:'draft',text:'Test fixture response',model:'fixture-model',provider:'llama.cpp'});
  assert.equal(calls[0].model,'fixture-model');assert.equal(calls[0].stream,false);
  assert.match(calls[0].messages[1].content,/Founder question/);
  assert.doesNotMatch(calls[0].messages[1].content,/Synthetic sample|Never included/);
  assert.equal(calls[0].max_tokens,220);
  assert.equal((await engine.run({kind:'assistant',prompt:'How should I prioritize?'},workspace)).kind,'assistant');
  assert.equal((await engine.run({kind:'strategy'},workspace)).kind,'strategy');
  assert.equal(calls.length,3);
});
test('rejects invalid or synthetic lead requests before model traffic', async t=>{
  let requests=0;
  const engine=await fixture(t,(req,res)=>{requests++;json(res,{data:[{id:'fixture'}]})});
  for(const [input,code] of [[{kind:'bad'},400],[{kind:'assistant',prompt:''},400],
    [{kind:'assistant',prompt:'a'.repeat(1601)},400],[{kind:'draft',leadId:'example'},404],
    [{kind:'draft',leadId:'missing'},404]]){
    await assert.rejects(engine.run(input,workspace),e=>e.status===code);
  }
  assert.equal(requests,0);
});
test('reports empty engine and rejects malformed generation results without fabricating output',async t=>{
  let empty=true;
  const engine=await fixture(t,(req,res)=>{
    if(req.url==='/v1/models')return json(res,{data:empty?[]:[{id:'fixture'}]});
    return json(res,{choices:[]});
  });
  assert.equal((await engine.status()).ready,false);
  await assert.rejects(engine.run({kind:'strategy'},workspace),e=>e.status===503);
  empty=false;
  await assert.rejects(engine.run({kind:'strategy'},workspace),e=>e.status===502);
  assert.equal((await engine.status()).busy,false);
});
test('starts at most one model generation and clears busy after completion',async t=>{
  let release,arrived;
  const waiting=new Promise(r=>arrived=r);
  const engine=await fixture(t,(req,res)=>{
    if(req.url==='/v1/models')return json(res,{data:[{id:'fixture'}]});
    release=()=>json(res,{choices:[{message:{content:'Done'}}]});arrived();
  });
  const first=engine.run({kind:'strategy'},workspace);await waiting;
  await assert.rejects(engine.run({kind:'strategy'},workspace),e=>e.status===429);
  release();assert.equal((await first).text,'Done');
  assert.equal((await engine.status()).busy,false);
});
test('rejects nonlocal configuration and refuses redirection',async t=>{
  assert.throws(()=>createAIEngine({port:'evil.com'}),/local port/);
  let unexpected=0;
  const engine=await fixture(t,(req,res)=>{
    if(req.url==='/v1/models')return res.writeHead(302,{Location:'http://127.0.0.1:'+req.socket.localPort+'/unexpected'}).end();
    unexpected++;json(res,{data:[{id:'fixture'}]});
  });
  assert.equal((await engine.status()).ready,false);
  assert.equal(unexpected,0);
});
