import {upsertLead} from '../dist/app/state.mjs';
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
export function saveRoundSelection(db,rounds,{roundId,revision,canonicalIds}){
 if(typeof roundId!=='string'||!Number.isSafeInteger(revision)||revision<0||!Array.isArray(canonicalIds)||canonicalIds.length<1||canonicalIds.length>12||canonicalIds.some(x=>typeof x!=='string'||x.length>160)||new Set(canonicalIds).size!==canonicalIds.length)fail(400,'Select 1–12 distinct results from this round.');
 db.db.exec('BEGIN IMMEDIATE');
 try{
  const w=db.read();if(w.revision!==revision)fail(409,'Workspace changed in another tab. Reload before saving this round.');
  const round=rounds.get(roundId);if(!round)fail(404,'Discovery round not found.');
  const selected=new Set(canonicalIds),items=round.items.filter(x=>selected.has(x.canonicalId));
  if(items.length!==selected.size)fail(400,'Selection contains results outside this round.');
  let next=w.state;const existing=new Set(next.leads.map(x=>x.source).filter(Boolean));let added=0,alreadySaved=0;
  for(const item of items){
   if(existing.has(item.source)){alreadySaved++;continue}
   next=upsertLead(next,{title:item.title,channel:item.channel,source:item.source,notes:item.notes,draft:'',status:'New'});
   existing.add(item.source);added++;
  }
  const persisted=added?db.write(revision,next):w;
  if(!persisted)fail(409,'Workspace changed. Reload before saving this round.');
  const all=[...new Set([...round.selectedCanonicalIds,...canonicalIds])];
  const updated=rounds.setSelection(roundId,{selectedCanonicalIds:all,workspaceRevision:persisted.revision});
  if(!updated)fail(409,'Round changed. Retry from the refreshed round.');
  db.db.exec('COMMIT');return {...persisted,round:updated,added,alreadySaved};
 }catch(e){try{db.db.exec('ROLLBACK')}catch{}throw e}
}
