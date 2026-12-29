/**
 * Garden public HTTPS HTML audit. One explicitly supplied public host; no crawling,
 * sign-in, browser execution, cookies, credentials, search rank or AI visibility.
 * Test seam accepts trusted dependency functions, never request-input options.
 */
import {lookup as dnsLookup} from 'node:dns/promises';
import {request as httpsRequest} from 'node:https';
import {isIP} from 'node:net';
import {checkServerIdentity} from 'node:tls';

const CAP=512*1024, DEADLINE=8000, MAX_REDIRECTS=3;
const blockedSuffix=['localhost','local','internal','lan','home','corp','test','invalid','example','onion','arpa'];
const fail=message=>new Error(message);

export function validatePublicHostname(input) {
 if(typeof input!=='string'||input.length>2048||!input.trim()||/[\x00-\x20\x7f\\]/.test(input.trim()))throw fail('Enter a public HTTPS hostname or URL.');
 const raw=input.trim();
 if(raw.includes('@')||raw.includes('?')||raw.includes('#'))throw fail('Credentials, queries and fragments are not accepted.');
 let u;try{u=new URL(/^[A-Za-z][\w+.-]*:\/\//.test(raw)?raw:'https://'+raw)}catch{throw fail('Enter a valid public HTTPS URL.')}
 if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash)throw fail('Only HTTPS on the standard port is accepted.');
 const host=u.hostname;
 if(host.length>253||host.endsWith('.')||isIP(host.replace(/^\[|\]$/g,''))||!host.includes('.')||host.split('.').some(label=>!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/.test(label))||blockedSuffix.some(s=>host===s||host.endsWith('.'+s)))throw fail('A public DNS hostname is required.');
 return u;
}

/** Conservative global address allowlist: rejects special-purpose/transition/documentation ranges. */
export function isPublicAddress(address) {
 const version=isIP(address);
 if(version===4){
  const [a,b,c]=address.split('.').map(Number);
  return !(
    a===0||a===10||a===127||a>=224||
    (a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||
    (a===192&&(b===168||(b===0&&(c===0||c===2))||(b===88&&c===99)))||
    (a===198&&(b===18||b===19||(b===51&&c===100)))||
    (a===203&&b===0&&c===113)
  );
 }
 if(version===6){
  // No mapped IPv4, zone ids, NAT64, link-local, ULA, multicast or reserved space.
  if(address.includes('.')||address.includes('%'))return false;
  const parts=address.toLowerCase().split(':'),a=parseInt(parts[0]||'0',16),b=parseInt(parts[1]||'0',16);
  return a>=0x2000&&a<=0x3fff&&!(a===0x2001&&(b<=0x1ff||b===0xdb8))&&a!==0x2002&&!(a===0x3fff&&b<=0xfff);
 }
 return false;
}
function abortable(promise,signal){
 if(signal.aborted)return Promise.reject(signal.reason);
 return new Promise((resolve,reject)=>{
  const abort=()=>{cleanup();reject(signal.reason)},cleanup=()=>signal.removeEventListener('abort',abort);
  signal.addEventListener('abort',abort,{once:true});
  Promise.resolve(promise).then(value=>{cleanup();resolve(value)},error=>{cleanup();reject(error)});
 });
}
const safeHeader=(v,max=1000)=>typeof v==='string'?v.slice(0,max).replace(/[\x00-\x1f\x7f]/g,' '):Array.isArray(v)?v.join(', ').slice(0,max).replace(/[\x00-\x1f\x7f]/g,' '):null;
const selectedHeaders=headers=>Object.fromEntries(['content-type','content-language','x-robots-tag','cache-control','last-modified'].map(key=>[key,safeHeader(headers?.[key])]).filter(([,v])=>v!==null));
function requestOnce(u,pinned,signal,request){
 return new Promise((resolve,reject)=>{
  let req,res,finished=false;
  const cleanup=()=>signal.removeEventListener('abort',onAbort);
  function finish(error,value){if(finished)return;finished=true;cleanup();if(error){res?.destroy();req?.destroy();reject(error)}else resolve(value)}
  const onAbort=()=>finish(signal.reason||fail('Audit timed out.'));
  if(signal.aborted){onAbort();return}
  signal.addEventListener('abort',onAbort,{once:true});
  try{
   req=request({
    protocol:'https:',hostname:u.hostname,port:443,path:u.pathname,method:'GET',
    // Node cannot re-resolve or reuse an agent connection. SNI and certificate identity stay on the user hostname.
    agent:false,family:pinned.family,autoSelectFamily:false,servername:u.hostname,rejectUnauthorized:true,
    checkServerIdentity,maxHeaderSize:16*1024,
    lookup(host,opts,cb){if(host!==u.hostname){cb(fail('Unexpected DNS lookup.'));return}
     if(opts?.all)cb(null,[{address:pinned.address,family:pinned.family}]);else cb(null,pinned.address,pinned.family)},
    headers:{'Accept':'text/html,application/xhtml+xml;q=0.9','Accept-Encoding':'identity','User-Agent':'Garden-Local-Public-Audit/0.8'}
   },response=>{
    res=response;const status=Number(res.statusCode),headers=res.headers||{};
    if([301,302,303,307,308].includes(status)){
     const location=headers.location;res.destroy();if(typeof location!=='string')finish(fail('Redirect lacks a valid location.'));else finish(null,{status,location});return;
    }
    if(status<200||status>299){finish(fail('Public HTTPS page returned HTTP '+status+'.'));return}
    if(!/^\s*(?:text\/html|application\/xhtml\+xml)(?:\s*;|\s*$)/i.test(headers['content-type']||'')){finish(fail('Only HTML response bodies are audited.'));return}
    if(headers['content-encoding']&&String(headers['content-encoding']).trim().toLowerCase()!=='identity'){finish(fail('Compressed response not accepted for a bounded audit.'));return}
    if(headers['content-length']!==undefined&&(!/^\d+$/.test(String(headers['content-length']))||Number(headers['content-length'])>CAP)){finish(fail('HTML body exceeds the 512 KiB audit limit.'));return}
    let size=0,chunks=[];
    res.on('data',chunk=>{const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=b.length;if(size>CAP){finish(fail('HTML body exceeds the 512 KiB audit limit.'));return}chunks.push(b)});
    res.once('error',()=>finish(fail('HTTPS body could not be read.')));
    res.once('aborted',()=>finish(fail('HTTPS body was interrupted.')));
    res.once('end',()=>finish(null,{status,headers:selectedHeaders(headers),body:Buffer.concat(chunks).toString('utf8'),bytes:size}));
   });
   req.once('error',()=>finish(fail('HTTPS request failed or TLS verification did not pass.')));
   req.end();
  }catch{finish(fail('HTTPS request could not be started.'))}
 });
}

/** Trusted dependency injection exists for offline tests, not public HTTP API input. */
export function makeAuditClient({resolve=dnsLookup,request=httpsRequest,timeoutMs=DEADLINE}={}){
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>DEADLINE)throw fail('Invalid audit deadline.');
 return async function audit(input){
  let u=validatePublicHostname(input);const original=u.hostname,requestedUrl=u.href;
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(fail('Audit timed out.')),timeoutMs);
  try{
   for(let hop=0;hop<=MAX_REDIRECTS;hop++){
    let addresses;try{addresses=await abortable(resolve(u.hostname,{all:true,verbatim:true}),ctrl.signal)}catch(e){if(ctrl.signal.aborted)throw ctrl.signal.reason;throw fail('Unable to resolve public hostname.')}
    if(!Array.isArray(addresses)||!addresses.length||addresses.some(a=>!a||![4,6].includes(a.family)||isIP(a.address)!==a.family||!isPublicAddress(a.address)))throw fail('Hostname resolves to a private, reserved or invalid address.');
    const pinned=addresses.find(a=>a.family===4)||addresses[0];
    const result=await requestOnce(u,pinned,ctrl.signal,request);
    if(result.location!==undefined){
     if(hop===MAX_REDIRECTS)throw fail('Too many HTTPS redirects.');
     let next;try{next=validatePublicHostname(new URL(result.location,u).href)}catch{throw fail('Redirect target is not a permitted public HTTPS URL.')}
     if(next.hostname!==original)throw fail('Cross-host redirects are not permitted.');
     u=next;continue;
    }
    return {...analyzeHtml(result.body,{url:u.href,headers:result.headers}),source:'public-https',requestedUrl,finalUrl:u.href,httpStatus:result.status,bodyBytes:result.bytes,redirects:hop};
   }
   throw fail('Too many HTTPS redirects.');
  }finally{clearTimeout(timer)}
 };
}
export const auditPublicSite=makeAuditClient();

const decode=v=>String(v??'').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(all,key)=>{const names={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};const k=key.toLowerCase();if(names[k]!==undefined)return names[k];const n=k.startsWith('#x')?parseInt(k.slice(2),16):parseInt(k.slice(1),10);return Number.isInteger(n)&&n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'\ufffd'});
const textValue=(v,max=500)=>decode(v).replace(/\s+/g,' ').trim().slice(0,max);
function attrs(raw){const out=Object.create(null),rx=/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;let m;while((m=rx.exec(raw))){const k=m[1].toLowerCase();if(!(k in out))out[k]=decode(m[2]??m[3]??m[4]??'')}return out}
/** Static best-effort tokenizer: no arbitrary HTML execution and no follow-up requests. */
function tokenize(html,visit){
 const lower=html.toLowerCase();let i=0;
 while(i<html.length){
  const start=html.indexOf('<',i);if(start<0){visit('text',html.slice(i));break}if(start>i)visit('text',html.slice(i,start));
  if(html.startsWith('<!--',start)){const end=html.indexOf('-->',start+4);if(end<0)break;i=end+3;continue}
  let end=start+1,q='';for(;end<html.length;end++){const c=html[end];if(q){if(c===q)q=''}else if(c==='"'||c==="'")q=c;else if(c==='>')break;else if(c==='<')break}
  if(end>=html.length)break;
  if(html[end]!=='>'||!/^<\/?[a-zA-Z!]/.test(html.slice(start,start+3))){visit('text','<');i=start+1;continue}
  const body=html.slice(start+1,end),m=body.match(/^(\/?)([a-zA-Z][\w:-]*)\b([\s\S]*)$/);i=end+1;if(!m)continue;
  const name=m[2].toLowerCase();
  if(m[1]){visit('close',name);continue}
  visit('open',name,attrs(m[3]));
  if(['script','style','textarea','xmp','iframe','noembed','noscript'].includes(name)){
   const close=lower.indexOf('</'+name,i);if(close<0)break;i=close;
  }
 }
}
export function analyzeHtml(html,{url=null,headers={}}={}){
 if(typeof html!=='string'||Buffer.byteLength(html,'utf8')>CAP)throw fail('Supply less than 512 KiB of HTML.');
 let title=null,description=null,canonical=null,lang=null,robots=[],h1=[],h1Count=0,depth=0,capture='',buf='';
 const finish=()=>{
  if(capture==='title'&&title===null)title=textValue(buf,500);
  if(capture==='h1'&&h1.length<12)h1.push(textValue(buf,300));capture='';buf='';
 };
 tokenize(html,(kind,name,a)=>{
  if(kind==='open'&&name==='template'){depth++;return}
  if(kind==='close'&&name==='template'){depth=Math.max(0,depth-1);return}
  if(depth)return;
  if(kind==='text'){if(capture&&buf.length<2000)buf+=name.slice(0,2000-buf.length);return}
  if(kind==='close'){if(name===capture)finish();return}
  if(name==='html'&&lang===null&&a.lang)lang=textValue(a.lang,80);
  if(name==='title'&&title===null){if(capture)finish();capture='title'}
  if(name==='h1'){if(capture)finish();h1Count++;capture='h1'}
  if(capture&&['br','p','div','span'].includes(name))buf+=' ';
  if(name==='meta'){
   const meta=(a.name||'').toLowerCase();
   if(meta==='description'&&description===null&&a.content!==undefined)description=textValue(a.content,1000);
   if(['robots','googlebot','bingbot'].includes(meta)&&a.content!==undefined&&robots.length<12)robots.push({name:meta,content:textValue(a.content,500)});
  }
  if(name==='link'&&canonical===null&&(a.rel||'').toLowerCase().split(/\s+/).includes('canonical')&&a.href)canonical=textValue(a.href,2000);
 });
 if(capture)finish();
 return {source:'provided-html',url,title:title||null,metaDescription:description||null,canonical,robotsMeta:robots,htmlLang:lang,h1Count,h1,headers:selectedHeaders(headers),
 limitations:['Static HTML metadata only; JavaScript-rendered content is not executed.','Canonical and robots directives are observed, not verified or followed.','No indexing, traffic, rankings, competitor, AI visibility or actual conversion measurement.']};
}
