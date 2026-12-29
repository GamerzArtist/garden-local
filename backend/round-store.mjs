// Garden's durable local record of public search responses. Never persists source
// documents, provider credentials, raw API payloads, or private workspace data.
import {randomUUID} from 'node:crypto';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const SOURCES={
  hn:{kind:'discussion',channel:'Hacker News'},
  github:{kind:'discussion',channel:'GitHub'},
  'github-users':{kind:'creator',channel:'GitHub'},
  'github-repos':{kind:'repository',channel:'GitHub'}
};
const now=()=>new Date().toISOString();
const columns=`id,source,query,incomplete,items_json,workspace_revision AS workspaceRevision,
 selected_json,fetched_at AS fetchedAt,created_at AS createdAt,updated_at AS updatedAt`;
const asRound=row=>row?{id:row.id,source:row.source,query:row.query,incomplete:!!row.incomplete,
 items:JSON.parse(row.items_json),workspaceRevision:row.workspaceRevision,
 selectedCanonicalIds:JSON.parse(row.selected_json),fetchedAt:row.fetchedAt,createdAt:row.createdAt,updatedAt:row.updatedAt}:null;
function scalar(value,max,message,{empty=false}={}){
 if(typeof value!=='string'||value.length>max||(!empty&&!value.trim())||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))fail(400,message);
 return value.trim();
}
function validateId(id){return scalar(id,128,'Invalid discovery round ID.')}
function revision(value){
 if(value===undefined||value===null)return null;
 if(!Number.isSafeInteger(value)||value<0)fail(400,'Invalid source workspace revision.');
 return value;
}
function sourceDate(value){
 const s=scalar(value,10,'Invalid public result date.',{empty:true});
 if(!s)return '';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s+'T00:00:00Z'))||
    new Date(s+'T00:00:00Z').toISOString().slice(0,10)!==s)fail(400,'Invalid public result date.');
 return s;
}
function retrievalTime(value){
 if(value===undefined)return now();
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)||
    !Number.isFinite(Date.parse(value)))fail(400,'Invalid public retrieval time.');
 const normalized=new Date(value).toISOString();
 if(normalized.slice(0,19)!==value.slice(0,19))fail(400,'Invalid public retrieval time.');
 return normalized;
}
function publicURL(type,value,id){
 // Only canonical, HTTPS, source-specific public routes. No arbitrary paths,
 // credentials, redirects, tracking queries, IPs, or alternate hosts.
 const url=scalar(value,1000,'Invalid public result URL.');
 if(type==='hn'){
   if(url!=='https://news.ycombinator.com/item?id='+id)fail(400,'Invalid Hacker News result URL.');
   return url;
 }
 const owner='[A-Za-z0-9][A-Za-z0-9-]{0,38}',repo='[A-Za-z0-9_.-]{1,100}';
 const ownerOnly=new RegExp('^https://github\\.com/'+owner+'$');
 const repository=new RegExp('^https://github\\.com/'+owner+'/'+repo+'$');
 const issue=new RegExp('^https://github\\.com/'+owner+'/'+repo+'/issues/[1-9][0-9]{0,19}$');
 const expected=type==='github-users'?ownerOnly:type==='github-repos'?repository:issue;
 if(!expected.test(url)||url.split('/').some(part=>part==='.'||part==='..'))fail(400,'Invalid GitHub result URL.');
 return url;
}
function itemFrom(type,raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))fail(400,'Invalid public search result.');
 const expected=SOURCES[type],id=scalar(raw.id,40,'Invalid public result ID.');
 if(!/^\d{1,40}$/.test(id))fail(400,'Invalid public result ID.');
 if(raw.kind!==expected.kind||raw.channel!==expected.channel)fail(400,'Public result source did not match the search.');
 const title=scalar(raw.title,240,'Invalid public result title.');
 const notes=scalar(raw.notes,1000,'Invalid public result notes.',{empty:true});
 return {id,canonicalId:type+':'+id,kind:expected.kind,title,channel:expected.channel,
  source:publicURL(type,raw.source,id),notes,date:sourceDate(raw.date)};
}
function selection(value,items){
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.length>12)fail(400,'Invalid selected public results.');
 const allowed=new Set(items.map(item=>item.canonicalId)),selected=[];
 for(const valueId of value){
   if(typeof valueId!=='string'||!allowed.has(valueId)||selected.includes(valueId))
      fail(400,'Selection must contain unique IDs from this discovery round.');
   selected.push(valueId);
 }
 return selected;
}
export class DiscoveryRoundStore{
 constructor(db,{maxRounds=100}={}){
   if(!db||typeof db.exec!=='function'||typeof db.prepare!=='function')throw new TypeError('A workspace SQLite connection is required.');
   if(!Number.isSafeInteger(maxRounds)||maxRounds<1||maxRounds>100)throw new TypeError('Invalid discovery round limit.');
   this.db=db;this.maxRounds=maxRounds;
   db.exec(`CREATE TABLE IF NOT EXISTS garden_discovery_rounds(
    id TEXT PRIMARY KEY NOT NULL,
    source TEXT NOT NULL CHECK(source IN ('hn','github','github-users','github-repos')),
    query TEXT NOT NULL CHECK(length(query) BETWEEN 2 AND 120),
    incomplete INTEGER NOT NULL CHECK(incomplete IN (0,1)),
    items_json TEXT NOT NULL CHECK(json_valid(items_json) AND json_type(items_json)='array' AND json_array_length(items_json)<=12),
    workspace_revision INTEGER CHECK(workspace_revision IS NULL OR workspace_revision>=0),
    selected_json TEXT NOT NULL CHECK(json_valid(selected_json) AND json_type(selected_json)='array' AND json_array_length(selected_json)<=12),
    fetched_at TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS garden_discovery_rounds_created ON garden_discovery_rounds(created_at DESC);`);
 }
 create(response,options={}){
   if(!response||typeof response!=='object'||Array.isArray(response)||!Object.hasOwn(SOURCES,response.source)||
      typeof response.incomplete!=='boolean'||!Array.isArray(response.items)||response.items.length>12)
     fail(400,'Invalid public discovery response.');
   if(!options||typeof options!=='object'||Array.isArray(options))fail(400,'Invalid discovery round options.');
   const query=scalar(response.query,120,'Public query must be 2 to 120 characters.');
   if(query.length<2)fail(400,'Public query must be 2 to 120 characters.');
   const items=response.items.map(item=>itemFrom(response.source,item));
   if(new Set(items.map(item=>item.canonicalId)).size!==items.length||
      new Set(items.map(item=>item.source)).size!==items.length)
     fail(400,'Duplicate public results in discovery round.');
   const selected=selection(options.selectedCanonicalIds,items),workspaceRevision=revision(options.workspaceRevision);
   const fetched=retrievalTime(options.fetchedAt),stamp=now(),id=randomUUID();
   const inserted=this.db.prepare(`INSERT INTO garden_discovery_rounds
      (id,source,query,incomplete,items_json,workspace_revision,selected_json,fetched_at,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM garden_discovery_rounds)<?`)
      .run(id,response.source,query,Number(response.incomplete),JSON.stringify(items),workspaceRevision,JSON.stringify(selected),fetched,stamp,stamp,this.maxRounds);
   if(!inserted.changes)fail(409,'Discovery round history is full. Remove an old round before continuing.');
   return this.get(id);
 }
 get(id){return asRound(this.db.prepare(`SELECT ${columns} FROM garden_discovery_rounds WHERE id=?`).get(validateId(id)))}
 list({limit=20,offset=0}={}){
   if(!Number.isSafeInteger(limit)||limit<1||limit>50||!Number.isSafeInteger(offset)||offset<0||offset>10000)
      fail(400,'Invalid discovery round page.');
   const rounds=this.db.prepare(`SELECT ${columns} FROM garden_discovery_rounds
      ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?`).all(limit,offset).map(asRound);
   const total=this.db.prepare('SELECT count(*) AS n FROM garden_discovery_rounds').get().n;
   return {rounds,total,limit,offset};
 }
 setSelection(id,options){
   validateId(id);
   if(!options||typeof options!=='object'||Array.isArray(options)||!Array.isArray(options.selectedCanonicalIds))
     fail(400,'Select public results from this round.');
   const round=this.get(id);if(!round)return null;
   const selected=selection(options.selectedCanonicalIds,round.items);
   const workspaceRevision=options.workspaceRevision===undefined?round.workspaceRevision:revision(options.workspaceRevision);
   const updated=this.db.prepare(`UPDATE garden_discovery_rounds SET selected_json=?,workspace_revision=?,updated_at=?
        WHERE id=?`).run(JSON.stringify(selected),workspaceRevision,now(),id);
   return updated.changes?this.get(id):null;
 }
 remove(id){return Boolean(this.db.prepare('DELETE FROM garden_discovery_rounds WHERE id=?').run(validateId(id)).changes)}
}
