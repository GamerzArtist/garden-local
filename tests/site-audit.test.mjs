import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import {validatePublicHostname,isPublicAddress,analyzeHtml,makeAuditClient} from '../backend/site-audit.mjs';
const pub={address:'93.184.216.34',family:4};
function mock(responses,{addresses=[pub]}={}){
 const calls=[],lookups=[],res=[...responses];
 const resolve=async(host,opts)=>{lookups.push({host,opts});return typeof addresses==='function'?addresses(lookups.length):addresses};
 const request=(opts,cb)=>{
  calls.push(opts);const req=new EventEmitter();
  req.destroy=()=>{};req.end=()=>queueMicrotask(()=>{
   const r=res.shift();if(!r){req.emit('error',new Error('missing fixture'));return}if(r.hang)return;
   const response=Readable.from(r.chunks||[r.body||'']);response.statusCode=r.status??200;response.headers=r.headers??{'content-type':'text/html'};cb(response);
  });return req;
 };
 return {calls,lookups,client:makeAuditClient({resolve,request})};
}
test('input accepts public HTTPS hostname or path, rejects port/IP/credentials/local query fragment',()=>{
 assert.equal(validatePublicHostname('example.com').href,'https://example.com/');
 assert.equal(validatePublicHostname('https://EXAMPLE.com/docs').href,'https://example.com/docs');
 for(const v of ['http://example.com','https://example.com:444','https://foo:secret@example.com','https://example.com?a=b','https://example.com/#x','https://127.0.0.1','https://2130706433/','https://0x7f000001','https://[::1]','https://foo.local','https://localhost','https://example.com.','https://example.com\\@evil.com'])assert.throws(()=>validatePublicHostname(v),undefined,v);
});
test('conservative globally routed address checks reject private, reserved, transition and mapped IPv6',()=>{
 for(const v of ['0.0.0.0','10.1.1.1','127.0.0.1','100.64.0.1','169.254.169.254','172.31.1.1','192.168.0.1','192.0.0.1','192.0.2.1','198.18.0.1','198.51.100.1','203.0.113.1','224.1.1.1','255.255.255.255','::1','::ffff:127.0.0.1','::ffff:7f00:1','fe80::1','fc00::1','2001:db8::1','2001:0::1','2002:7f00:1::1','3fff::1','ff02::1'])assert.equal(isPublicAddress(v),false,v);
 for(const v of ['93.184.216.34','8.8.8.8','2606:4700:4700::1111','2001:4860:4860::8888'])assert.equal(isPublicAddress(v),true,v);
});
test('extract observed static facts and never follow canonical',()=>{
 const html='<html lang="en"><!-- <h1>bad</h1> --><head><title>A &amp; B</title><meta content="clear > useful" name="description"><meta name="robots" content="noindex"><link rel="alternate canonical" href="https://elsewhere.com/"></head><body><script>const x="<h1>fake</h1>"</script><template><h1>hidden</h1></template><h1>Real <em>heading</em></h1><h1>Second</h1></body></html>';
 const r=analyzeHtml(html,{url:'https://example.com/',headers:{'x-robots-tag':'noarchive','set-cookie':'secret'}});
 assert.equal(r.title,'A & B');assert.equal(r.metaDescription,'clear > useful');assert.equal(r.canonical,'https://elsewhere.com/');assert.deepEqual(r.robotsMeta,[{name:'robots',content:'noindex'}]);assert.equal(r.h1Count,2);assert.deepEqual(r.h1,['Real heading','Second']);assert.equal(r.htmlLang,'en');assert.deepEqual(r.headers,{'x-robots-tag':'noarchive'});assert.equal(r.source,'provided-html');
});
test('HTTPS request pins vetted address, preserves hostname/SNI, rejects auth cookies, validates certificate',async()=>{
 const m=mock([{body:'<title>Garden</title><h1>Hi</h1>'}]);
 const r=await m.client('https://example.com/path');assert.equal(r.title,'Garden');assert.equal(r.source,'public-https');assert.equal(r.finalUrl,'https://example.com/path');assert.equal(r.httpStatus,200);assert.equal(r.redirects,0);assert.equal(m.lookups.length,1);
 const o=m.calls[0];assert.equal(o.servername,'example.com');assert.equal(o.hostname,'example.com');assert.equal(o.rejectUnauthorized,true);assert.equal(typeof o.checkServerIdentity,'function');assert.equal(o.agent,false);assert.equal(o.autoSelectFamily,false);assert.equal(o.path,'/path');assert.equal(o.headers.Cookie,undefined);assert.equal(o.headers.Authorization,undefined);
 o.lookup('example.com',{},(e,address,family)=>{assert.ifError(e);assert.equal(address,pub.address);assert.equal(family,4)});
 o.lookup('example.com',{all:true},(e,list)=>{assert.ifError(e);assert.deepEqual(list,[pub])});o.lookup('evil.com',{},e=>assert.ok(e));
});
test('mixed public/private answer causes zero requests; family mismatch and empty DNS rejected',async()=>{
 for(const addresses of [[pub,{address:'10.0.0.1',family:4}],[{address:'8.8.8.8',family:6}],[]]){const m=mock([],{addresses});await assert.rejects(m.client('example.com'),/private, reserved or invalid/);assert.equal(m.calls.length,0)}
});
test('same host redirect is re-resolved and revalidated; public to private rebound blocked',async()=>{
 const m=mock([{status:301,headers:{location:'/next'}},{body:'<title>Next</title>'}]);const r=await m.client('example.com');assert.equal(r.finalUrl,'https://example.com/next');assert.equal(r.redirects,1);assert.equal(m.lookups.length,2);
 const rebound=mock([{status:302,headers:{location:'/next'}}],{addresses:n=>n===1?[pub]:[{address:'127.0.0.1',family:4}]});await assert.rejects(rebound.client('example.com'),/private/);assert.equal(rebound.calls.length,1);
});
test('cross-host, downgraded, credentialed, query and redirect-loop targets refused',async()=>{
 for(const location of ['https://other.com/','http://example.com/','https://foo:bar@example.com/','/next?token=foo']){const m=mock([{status:302,headers:{location}}]);await assert.rejects(m.client('example.com'),/Redirect target|Cross-host/);assert.equal(m.calls.length,1)}
 const loop=mock(Array.from({length:4},()=>({status:302,headers:{location:'/loop'}})));await assert.rejects(loop.client('example.com'),/Too many/);assert.equal(loop.calls.length,4);
});
test('body caps both declared and streamed, non HTML/compression/status rejected',async()=>{
 for(const [r,error] of [
  [{headers:{'content-type':'text/html','content-length':'524289'}},/512 KiB/],
  [{chunks:[Buffer.alloc(300000),Buffer.alloc(300000)]},/512 KiB/],
  [{headers:{'content-type':'application/json'}},/Only HTML/],
  [{headers:{'content-type':'text/html','content-encoding':'gzip'}},/Compressed/],
  [{status:401},/HTTP 401/]
 ])await assert.rejects(mock([r]).client('example.com'),error);
});
test('deadline caps DNS and stalled request; provided HTML cap',async()=>{
 const dnsHang=makeAuditClient({resolve:()=>new Promise(()=>{}),request:()=>assert.fail('must not request'),timeoutMs:20});await assert.rejects(dnsHang('example.com'),/timed out/);
 const reqHang=makeAuditClient({resolve:async()=>[pub],request:()=>{const r=new EventEmitter;r.end=()=>{};r.destroy=()=>{};return r},timeoutMs:20});await assert.rejects(reqHang('example.com'),/timed out/);
 assert.throws(()=>analyzeHtml('a'.repeat(524289)),/512 KiB/);
});
