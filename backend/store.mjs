import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createState,validState,domain,sourceLink,metrics,dailyProgress } from '../dist/app/state.mjs';

const str=(v,n)=>typeof v==='string'&&v.length<=n;
const nonempty=(v,n)=>str(v,n)&&v.trim().length>0;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v));
function fail(){throw new Error('Invalid workspace data.')}
export function validateWorkspace(s){
  if(!validState(s)||!s.prefs||!['light','dark'].includes(s.prefs.theme)||!Number.isInteger(s.prefs.dailyGoal)||s.prefs.dailyGoal<1||s.prefs.dailyGoal>99||!str(s.prefs.notes,8000))fail();
  const p=s.project;if(!nonempty(p.name,100)||!str(p.domain,256)||domain(p.domain)!==p.domain||!str(p.summary,4000)||!str(p.audience,500))fail();
  for(const key of ['leads','tasks','competitors']){
    if(s[key].length>3000||new Set(s[key].map(v=>v.id)).size!==s[key].length||s[key].some(v=>!nonempty(v.id,128)))fail();
  }
  for(const l of s.leads)if(!nonempty(l.title,240)||!nonempty(l.channel,30)||!str(l.source,2000)||(l.source&&sourceLink(l.source)!==l.source)||!str(l.notes,4000)||!str(l.draft,8000)||!date(l.date)||(l.sentDate!==undefined&&l.sentDate!==''&&!date(l.sentDate)))fail();
  for(const t of s.tasks)if(!nonempty(t.title,240)||!nonempty(t.category,50))fail();
  for(const c of s.competitors)if(!nonempty(c.name,100)||!str(c.domain,256)||domain(c.domain)!==c.domain||!str(c.notes,4000))fail();
  // Drop unknown fields at the trust boundary.
  const pick=(v,keys)=>Object.fromEntries(keys.filter(k=>v[k]!==undefined).map(k=>[k,v[k]]));
  return {version:1,prefs:pick(s.prefs,['theme','dailyGoal','notes']),project:pick(p,['name','domain','summary','audience']),leads:s.leads.map(v=>pick(v,['id','title','channel','source','notes','draft','status','date','sample','sentDate'])),tasks:s.tasks.map(v=>pick(v,['id','title','category','done'])),competitors:s.competitors.map(v=>pick(v,['id','name','domain','notes']))};
}
export class WorkspaceStore {
  constructor(file){
    if(file!==':memory:')mkdirSync(dirname(file),{recursive:true});
    this.db=new DatabaseSync(file);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, json TEXT NOT NULL, updated TEXT NOT NULL);');
    this.db.prepare('INSERT OR IGNORE INTO workspace VALUES(1,0,?,?)').run(JSON.stringify(createState()),new Date().toISOString());
  }
  read(){const r=this.db.prepare('SELECT revision,json,updated FROM workspace WHERE id=1').get();return {revision:r.revision,state:JSON.parse(r.json),updated:r.updated}}
  write(expected,state){
    if(!Number.isSafeInteger(expected)||expected<0)throw new Error('Invalid revision.');
    const clean=validateWorkspace(state);
    const updated=new Date().toISOString();
    const result=this.db.prepare('UPDATE workspace SET revision=revision+1,json=?,updated=? WHERE id=1 AND revision=?').run(JSON.stringify(clean),updated,expected);
    if(!result.changes)return null;
    return {revision:expected+1,state:clean,updated};
  }
  summary(){const w=this.read();return {revision:w.revision,updated:w.updated,metrics:metrics(w.state),daily:dailyProgress(w.state)}}
  close(){this.db.close()}
}

export function nextActions(s){
 const saved=s.leads.filter(x=>!x.sample);
 return {ready:saved.filter(x=>x.status==='Ready'&&x.draft.trim()).map(x=>({id:x.id,title:x.title,channel:x.channel})),
 draft:saved.filter(x=>['New','Drafting','Ready'].includes(x.status)&&!x.draft.trim()).map(x=>({id:x.id,title:x.title,channel:x.channel})),
 tasks:s.tasks.filter(x=>!x.done).map(x=>({id:x.id,title:x.title,category:x.category})),
 metrics:metrics(s)};
}
