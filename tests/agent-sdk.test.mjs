import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {createAgentSDKEngine} from '../backend/agent-sdk.mjs';
const sdkInstalled=(()=>{try{import.meta.resolve('@openai/agents');import.meta.resolve('openai');return true}catch{return false}})();
const workspace={
 project:{name:'Garden SDK fixture',domain:'example.com',summary:'A planning tool',audience:'Founders'},
 prefs:{dailyGoal:3},leads:[{id:'real',title:'Interesting lead',source:'https://example.com/topic',channel:'Forum',notes:'Needs advice',status:'New',draft:'',sample:false},
 {id:'fake',title:'Synthetic secret',sample:true}],tasks:[],competitors:[]
};
const json=(res,data,status=200)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(data));
async function fixture(t,handler){
 const server=http.createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}));
 return createAgentSDKEngine({port:server.address().port,model:'',key:'garden-local',timeoutMs:4000});
}
async function read(req){let raw='';for await(const part of req)raw+=part;return JSON.parse(raw)}
const completion=()=>({id:'chatcmpl-fixture',object:'chat.completion',created:Math.floor(Date.now()/1000),model:'fixture-model',choices:[{index:0,message:{role:'assistant',content:'Fixture answer from SDK'},finish_reason:'stop',logprobs:null}],usage:{prompt_tokens:25,completion_tokens:8,total_tokens:33}});
test('optional actual Agent SDK Runner calls local model and produces bounded editable response',{skip:!sdkInstalled},async t=>{
 const calls=[];
 const engine=await fixture(t,async(req,res)=>{
   if(req.url==='/v1/models')return json(res,{data:[{id:'fixture-model'}]});
   if(req.url==='/v1/chat/completions'){calls.push({headers:req.headers,body:await read(req)});return json(res,completion())}
   return json(res,{},404);
 });
 assert.deepEqual(await engine.status(),{ready:true,provider:'llama.cpp',model:'fixture-model',busy:false,adapter:'openai-agents-sdk'});
 assert.deepEqual(await engine.run({kind:'draft',leadId:'real'},workspace),{kind:'draft',text:'Fixture answer from SDK',model:'fixture-model',provider:'llama.cpp',adapter:'openai-agents-sdk'});
 assert.equal(calls.length,1);const {body,headers}=calls[0];
 assert.equal(body.model,'fixture-model');assert.equal(body.stream,false);assert.equal(headers.authorization,'Bearer garden-local');
 assert.equal(body.max_tokens??body.max_completion_tokens,220);
 assert.match(JSON.stringify(body.messages),/Interesting lead/);assert.doesNotMatch(JSON.stringify(body.messages),/Synthetic secret/);
 assert.equal((body.tools||[]).length,0);
 assert.equal((await engine.status()).busy,false);
});
test('SDK path shares request validation, missing/synthetic IDs cannot generate',async t=>{
 let requests=0;
 const engine=await fixture(t,(req,res)=>{requests++;json(res,{data:[{id:'fixture-model'}]})});
 await assert.rejects(engine.run({kind:'draft',leadId:'fake'},workspace),e=>e.status===404);
 await assert.rejects(engine.run({kind:'assistant',prompt:'  '},workspace),e=>e.status===400);
 assert.equal(requests,0);
});
test('optional Agents SDK refuses redirect and reports errors honestly',{skip:!sdkInstalled},async t=>{
 let unexpected=0;const engine=await fixture(t,(req,res)=>{
   if(req.url==='/v1/models')return json(res,{data:[{id:'fixture-model'}]});
   if(req.url==='/v1/chat/completions')return res.writeHead(302,{Location:'http://127.0.0.1:'+req.socket.localPort+'/unexpected'}).end();
   unexpected++;json(res,completion());
 });
 await assert.rejects(engine.run({kind:'strategy'},workspace),e=>e.status===502);
 assert.equal(unexpected,0);assert.equal((await engine.status()).busy,false);
});
