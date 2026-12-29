// Durable, local-only AI run history; no model/system prompts or workspace snapshots.
import { randomUUID } from 'node:crypto';
const KINDS=new Set(['assistant','draft','strategy']);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const columns=`id,kind,prompt,source_revision AS sourceRevision,lead_id AS leadId,status,
  result,error,model,provider,adapter,created_at AS createdAt,updated_at AS updatedAt,
  finished_at AS finishedAt`;
const now=()=>new Date().toISOString();
function str(v,max,message,{optional=false,empty=false}={}){
  if(optional&&(v===undefined||v===null))return null;
  if(typeof v!=='string'||v.length>max||(!empty&&!v.trim()))fail(400,message);
  return v;
}
function idCheck(id){return str(id,128,'Invalid AI run ID.')}
export class AgentRunStore {
  constructor(db,{maxRuns=1000}={}){
    if(!db||typeof db.exec!=='function'||typeof db.prepare!=='function')throw new TypeError('A workspace SQLite connection is required.');
    if(!Number.isSafeInteger(maxRuns)||maxRuns<1||maxRuns>10000)throw new TypeError('Invalid run history limit.');
    this.db=db;this.maxRuns=maxRuns;
    db.exec(`CREATE TABLE IF NOT EXISTS garden_agent_runs(
      id TEXT PRIMARY KEY NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('assistant','draft','strategy')),
      prompt TEXT NOT NULL CHECK(length(prompt)<=1600),
      source_revision INTEGER NOT NULL CHECK(source_revision>=0),
      lead_id TEXT CHECK(lead_id IS NULL OR length(lead_id)<=128),
      status TEXT NOT NULL CHECK(status IN ('pending','succeeded','failed','interrupted')),
      result TEXT CHECK(result IS NULL OR length(result)<=8000),
      error TEXT CHECK(error IS NULL OR length(error)<=500),
      model TEXT CHECK(model IS NULL OR length(model)<=512),
      provider TEXT CHECK(provider IS NULL OR length(provider)<=64),
      adapter TEXT CHECK(adapter IS NULL OR length(adapter)<=64),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT,
      CHECK((status='pending' AND finished_at IS NULL) OR (status<>'pending' AND finished_at IS NOT NULL))
    );
    CREATE INDEX IF NOT EXISTS garden_agent_runs_created ON garden_agent_runs(created_at DESC);
    CREATE INDEX IF NOT EXISTS garden_agent_runs_status ON garden_agent_runs(status);`);
  }
  start(input){
    if(!input||typeof input!=='object'||Array.isArray(input)||!KINDS.has(input.kind))
      fail(400,'Choose a valid AI run kind.');
    if(!Number.isSafeInteger(input.sourceRevision)||input.sourceRevision<0)
      fail(400,'Invalid source workspace revision.');
    const prompt=str(input.prompt??'',1600,'Prompt must be at most 1600 characters.',{empty:true});
    if(input.kind==='assistant'&&!prompt.trim())fail(400,'Ask the assistant a question first.');
    const leadId=str(input.leadId,128,'Invalid opportunity ID.',{optional:true});
    if(input.kind==='draft'&&!leadId)fail(400,'Select an opportunity first.');
    const id=randomUUID(),stamp=now();
    const inserted=this.db.prepare(`INSERT INTO garden_agent_runs
      (id,kind,prompt,source_revision,lead_id,status,created_at,updated_at)
      SELECT ?,?,?,?,?,'pending',?,? WHERE (SELECT count(*) FROM garden_agent_runs)<?`)
      .run(id,input.kind,prompt,input.sourceRevision,leadId,stamp,stamp,this.maxRuns);
    if(!inserted.changes)fail(409,'AI run history is full. Remove an old completed run before continuing.');
    return this.get(id);
  }
  get(id){
    return this.db.prepare(`SELECT ${columns} FROM garden_agent_runs WHERE id=?`)
      .get(idCheck(id))??null;
  }
  list({limit=20,offset=0}={}){
    if(!Number.isSafeInteger(limit)||limit<1||limit>50||!Number.isSafeInteger(offset)||offset<0||offset>10000)
      fail(400,'Invalid run history page.');
    const runs=this.db.prepare(`SELECT ${columns} FROM garden_agent_runs
      ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?`).all(limit,offset);
    const total=this.db.prepare('SELECT count(*) AS n FROM garden_agent_runs').get().n;
    return {runs,total,limit,offset};
  }
  finishSuccess(id,output){
    idCheck(id);
    if(!output||typeof output!=='object'||Array.isArray(output))fail(400,'Invalid AI run result.');
    const text=str(output.text,8000,'Invalid AI run result.');
    const model=str(output.model,512,'Invalid AI model.');
    const provider=str(output.provider,64,'Invalid AI provider.');
    const adapter=str(output.adapter,64,'Invalid AI adapter.',{optional:true});
    const stamp=now();
    const changed=this.db.prepare(`UPDATE garden_agent_runs SET
      status='succeeded',result=?,model=?,provider=?,adapter=?,error=NULL,updated_at=?,finished_at=?
      WHERE id=? AND status='pending'`).run(text,model,provider,adapter,stamp,stamp,id);
    return changed.changes?this.get(id):null;
  }
  finishFailure(id,{error}={}){
    idCheck(id);
    // The caller supplies the safe visible error, not an exception or stack.
    const message=typeof error==='string'&&error.trim()?error.trim().slice(0,500):'Local AI run failed.';
    const stamp=now();
    const changed=this.db.prepare(`UPDATE garden_agent_runs SET
      status='failed',error=?,updated_at=?,finished_at=? WHERE id=? AND status='pending'`)
      .run(message,stamp,stamp,id);
    return changed.changes?this.get(id):null;
  }
  interruptPending(){
    const stamp=now();
    return this.db.prepare(`UPDATE garden_agent_runs SET status='interrupted',error=?,
       updated_at=?,finished_at=? WHERE status='pending'`)
      .run('The local app restarted before this run finished.',stamp,stamp).changes;
  }
  remove(id){
    idCheck(id);
    const removed=this.db.prepare("DELETE FROM garden_agent_runs WHERE id=? AND status<>'pending'").run(id);
    if(removed.changes)return true;
    if(this.get(id)?.status==='pending')fail(409,'Wait for this AI run to finish before removing it.');
    return false;
  }
}
