const sources={hn:'https://hn.algolia.com/api/v1/search_by_date',github:'https://api.github.com/search/issues','github-users':'https://api.github.com/search/users','github-repos':'https://api.github.com/search/repositories'};
const clip=(s,n)=>String(s??'').trim().slice(0,n);
const error=(status,message)=>Object.assign(new Error(message),{status});
const linkHandle=/^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const linkRepo=/^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
const linkIssue=/^https:\/\/github\.com\/[^\s/]+\/[^\s/]+\/issues\/\d+$/;
const linkHN=/^https:\/\/news\.ycombinator\.com\/item\?id=\d+$/;
const count=v=>Number.isFinite(Number(v))?Math.max(0,Math.trunc(Number(v))):0;
export async function discover(input,fetcher=fetch){
 const kind=input?.source,q=clip(input?.query,120);
 if(!Object.hasOwn(sources,kind)||q.length<2||typeof input.query!=='string'||input.query.length>120)throw error(400,'Choose a source and enter a 2–120 character public search.');
 const u=new URL(sources[kind]);
 if(kind==='hn'){u.searchParams.set('query',q);u.searchParams.set('tags','story');u.searchParams.set('hitsPerPage','12')}
 else{
   u.searchParams.set('q',kind==='github'?q+' is:issue is:open':kind==='github-users'?q+' type:user':q+' is:public');
   if(kind==='github')u.searchParams.set('sort','updated');
   if(kind==='github-repos')u.searchParams.set('sort','stars');
   u.searchParams.set('per_page','12');
 }
 let r;try{r=await fetcher(u,{signal:AbortSignal.timeout(12000),redirect:'error',headers:{'Accept':'application/json','User-Agent':'GardenLocal/0.8'}})}catch{throw error(502,'Search source unavailable. Try later or use saved leads.')}
 if(!r.ok){await r.body?.cancel();throw error(r.status===403||r.status===429?429:502,'Public source is unavailable or rate-limited.')}
 let response;try{let size=0,parts=[],reader=r.body.getReader();for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1500000){await reader.cancel();throw Error()}parts.push(Buffer.from(value))}response=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{throw error(502,'Unexpected source response.')}
 const arr=kind==='hn'?response.hits:response.items;if(!Array.isArray(arr))throw error(502,'Unexpected source response.');
 function normalize(x){
  if(kind==='hn')return {id:clip(x.objectID,40),kind:'discussion',title:clip(x.title||x.story_title,240),channel:'Hacker News',source:'https://news.ycombinator.com/item?id='+encodeURIComponent(x.objectID),notes:'Public HN discussion. '+count(x.num_comments)+' comments; '+count(x.points)+' points.',date:clip(x.created_at,10)};
  if(kind==='github-users')return {id:clip(x.id,40),kind:'creator',title:clip(x.login,120),channel:'GitHub',source:clip(x.html_url,1000),notes:'Public GitHub developer profile. Review the profile and their work before deciding relevance; audience reach is not measured.',date:''};
  if(kind==='github-repos')return {id:clip(x.id,40),kind:'repository',title:clip(x.full_name,240),channel:'GitHub',source:clip(x.html_url,1000),notes:'Public repository · '+count(x.stargazers_count)+' stars · '+clip(x.language||'Language not listed',50)+(x.description?' · '+clip(x.description,600):''),date:clip(x.updated_at,10)};
  return {id:clip(x.id,40),kind:'discussion',title:clip(x.title,240),channel:'GitHub',source:clip(x.html_url,1000),notes:'Public issue. '+count(x.comments)+' comments.',date:clip(x.updated_at,10)};
 }
 const link=kind==='hn'?linkHN:kind==='github-users'?linkHandle:kind==='github-repos'?linkRepo:linkIssue;
 return {source:kind,query:q,incomplete:response.incomplete_results===true,items:arr.slice(0,12).filter(x=>x&&typeof x==='object'&&(kind!=='github-users'||x.type==='User')&&(kind!=='github-repos'||x.private===false)).map(normalize).filter(x=>x.title&&link.test(x.source))};
}
