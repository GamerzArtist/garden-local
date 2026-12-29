const sources={hn:'https://hn.algolia.com/api/v1/search_by_date',github:'https://api.github.com/search/issues'};
const clip=(s,n)=>String(s??'').trim().slice(0,n);
const error=(status,message)=>Object.assign(new Error(message),{status});
export async function discover(input,fetcher=fetch){
 const kind=input?.source,q=clip(input?.query,120);
 if(!Object.hasOwn(sources,kind)||q.length<2||typeof input.query!=='string'||input.query.length>120)throw error(400,'Choose a source and enter a 2–120 character public search.');
 const u=new URL(sources[kind]);if(kind==='hn'){u.searchParams.set('query',q);u.searchParams.set('tags','story');u.searchParams.set('hitsPerPage','12')}else{u.searchParams.set('q',q+' is:issue is:open');u.searchParams.set('sort','updated');u.searchParams.set('per_page','12')}
 let r;try{r=await fetcher(u,{signal:AbortSignal.timeout(12000),redirect:'error',headers:{'Accept':'application/json','User-Agent':'GardenLocal/0.7'}})}catch{throw error(502,'Search source unavailable. Try later or use saved leads.')}
 if(!r.ok){await r.body?.cancel();throw error(r.status===403||r.status===429?429:502,'Public source is unavailable or rate-limited.')}
 let response;try{let size=0,parts=[],reader=r.body.getReader();for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1500000){await reader.cancel();throw Error()}parts.push(Buffer.from(value))}response=JSON.parse(Buffer.concat(parts).toString('utf8'))}catch{throw error(502,'Unexpected source response.')}
 const arr=kind==='hn'?response.hits:response.items;
 if(!Array.isArray(arr))throw error(502,'Unexpected source response.');
 const items=arr.slice(0,12).map(x=>kind==='hn'?{id:clip(x.objectID,40),title:clip(x.title||x.story_title,240),channel:'Hacker News',source:'https://news.ycombinator.com/item?id='+encodeURIComponent(x.objectID),notes:'Public HN discussion. '+Number(x.num_comments||0)+' comments; '+Number(x.points||0)+' points.',date:clip(x.created_at,10)}:{id:clip(x.id,40),title:clip(x.title,240),channel:'GitHub',source:clip(x.html_url,1000),notes:'Public issue. '+Number(x.comments||0)+' comments.',date:clip(x.updated_at,10)}).filter(x=>x.title&&/^https:\/\/(news\.ycombinator\.com\/item\?id=\d+|github\.com\/[^\s/]+\/[^\s/]+\/issues\/\d+)$/.test(x.source));
 return {source:kind,query:q,items};
}
