// Optional OpenAI Agents SDK adapter for Garden's local llama.cpp provider.
// This is a real SDK Runner and Agent, intentionally tool-free, bounded to a
// single model turn. A local instruction model need not support tool calling.
import { createAIEngine, normalizeRequest } from './ai.mjs';
const errorWith=(status,message)=>Object.assign(new Error(message),{status});
let sdkPromise;
async function sdk(){
  if(!sdkPromise)sdkPromise=Promise.all([import('@openai/agents'),import('openai')]).then(([agents,openai])=>{
    // Disable both SDK-wide tracing and per-Runner tracing. No trace export.
    agents.setTracingDisabled(true);
    return {...agents,OpenAI:openai.default};
  }).catch(()=>{throw errorWith(503,'Optional Agents SDK dependencies are not installed. Run npm install in Garden.')});
  return sdkPromise;
}
const adapter='openai-agents-sdk';
function cleanAnswer(raw){
  return typeof raw==='string'?raw.replace(/<think>[\s\S]*?<\/think>/gi,'').replace(/<think>[\s\S]*$/i,'').trim().slice(0,8000):'';
}
function secureLocalFetch(origin){
  return async(input,init)=>{
    const target=new URL(input instanceof Request?input.url:input);
    const method=(init?.method||(input instanceof Request?input.method:'GET')).toUpperCase();
    if(target.origin!==origin || target.username || target.password ||
       target.pathname!=='/v1/chat/completions'||target.search||target.hash||method!=='POST')
      throw new Error('Agents SDK network request blocked; local model inference only.');
    const response=await fetch(input,{...init,redirect:'error'});
    // SDK is non-streaming. Guard the local provider response size before
    // allowing SDK parsing; no remote fetch or unbounded response buffering.
    const limit=2*1024*1024;
    if(Number(response.headers.get('content-length'))>limit){
      await response.body?.cancel();throw new Error('Local AI response too large.');
    }
    const reader=response.body?.getReader();const parts=[];let size=0;
    if(reader)for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();throw new Error('Local AI response too large.')}
      parts.push(value);
    }
    const headers=new Headers(response.headers);headers.delete('content-encoding');headers.delete('content-length');
    return new Response(parts.length?Buffer.concat(parts):null,{status:response.status,statusText:response.statusText,headers});
  }
}

export function createAgentSDKEngine(options={}){
  // Direct adapter performs the identical strict loopback configuration validation
  // and model discovery; never use a hosted provider as an implicit fallback.
  const discovery=createAIEngine(options);
  const port=Number(options.port??process.env.GARDEN_AI_PORT??8080);
  const timeoutMs=Number(options.timeoutMs??process.env.GARDEN_AI_TIMEOUT_MS??180000);
  const origin='http://127.0.0.1:'+port;
  let busy=false;
  async function status(){
    try{await sdk(); const state=await discovery.status();return {...state,busy,adapter}}
    catch(e){return {ready:false,provider:'llama.cpp',busy,adapter,error:e.message}}
  }
  async function run(input,workspace){
    const {kind,messages}=normalizeRequest(input,workspace);
    if(busy)throw errorWith(429,'Garden is already generating a response. Wait for it to finish.');
    busy=true;
    try{
      const {Agent,Runner,OpenAIChatCompletionsModel,OpenAI}=await sdk();
      const active=await discovery.status();
      if(!active.ready)throw errorWith(503,active.error||'Local AI engine is offline.');
      const client=new OpenAI({baseURL:origin+'/v1',apiKey:options.key??process.env.GARDEN_AI_KEY??'garden-local',organization:null,project:null,
        maxRetries:0,timeout:timeoutMs,fetch:secureLocalFetch(origin)});
      const model=new OpenAIChatCompletionsModel(client,active.model,{strictFeatureValidation:true});
      const agent=new Agent({
        name:'Garden '+kind,instructions:messages[0].content,model,tools:[],handoffs:[],
        modelSettings:{temperature:0.55,maxTokens:kind==='draft'?220:420}
      });
      // A deliberate single-turn, no-tools Agent. Tool-calling is not assumed
      // to work with the loaded local model; nothing is written or sent.
      const signal=AbortSignal.timeout(timeoutMs);
      const runner=new Runner({tracingDisabled:true});
      const result=await runner.run(agent,messages[1].content,{maxTurns:1,signal});
      const text=cleanAnswer(result.finalOutput);
      if(!text)throw errorWith(502,'Local AI returned no answer. Retry with a shorter prompt or another model.');
      return {kind,text,model:active.model,provider:'llama.cpp',adapter};
    }catch(e){
      if(e.status===400||e.status===404||e.status===429||e.status===502||e.status===503||e.status===504)throw e;
      if(/timeout|abort/i.test(e.name||''))throw errorWith(504,'Local AI took too long. Try a shorter request or a faster model.');
      throw errorWith(502,'The local Agents SDK could not complete this request. Check model compatibility and server status.');
    }finally{busy=false}
  }
  return {status,run};
}
