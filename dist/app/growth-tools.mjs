import {getAIStatus,runAI,publicSearch,getInsights,searchSaved,currentRevision} from './backend.mjs';
import {upsertLead,updatePreferences} from './state.mjs';
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const button=(label,action,id='',cls='ghost')=>'<button type="button" class="'+cls+'" data-tool-action="'+action+'" data-tool-id="'+esc(id)+'">'+label+'</button>';
const panel=(title,content)=>'<section class="panel"><div class="panel-head"><h2>'+title+'</h2></div>'+content+'</section>';
const empty=t=>'<p class="empty">'+esc(t)+'</p>';
export function createGrowthTools(hooks){
 const {state,render,page,navigate,commit,editLead,notify}=hooks;
 let report=null,range=30,reportError='',reportSequence=0;
 let searchMode='hn',query='',results=[],searched=false,searchBusy=false,searchError='';
 let status=null,engineError='',kind='assistant',leadId='',prompt='',answer='',result=null,aiBusy=false;
 let statusSequence=0;
 let resultQueryMode='hn';
 function capture(){const a=document.querySelector('#ai-form');if(a&&!aiBusy){const d=new FormData(a);kind=String(d.get('kind')||'assistant');leadId=String(d.get('leadId')||'');prompt=String(d.get('prompt')||'')}const out=document.querySelector('#ai-answer');if(out)answer=out.value;const f=document.querySelector('#discovery-form');if(f&&!searchBusy){const d=new FormData(f);searchMode=String(d.get('source')||'hn');query=String(d.get('query')||'')}}
 function redraw(target,captureInputs=true){if(page()===target){if(captureInputs)capture();render()}}
 async function refreshEngine(){const i=++statusSequence;try{const x=await getAIStatus();if(i!==statusSequence)return;status=x;engineError=''}catch(e){if(i!==statusSequence)return;status=null;engineError=e.message}redraw('Assistant')}
 async function refreshReport(){const i=++reportSequence;report=null;reportError='';redraw('Analytics');try{const r=await getInsights(range);if(i!==reportSequence)return;report=r}catch(e){if(i!==reportSequence)return;reportError=e.message}redraw('Analytics')}
 function enter(p){if(p==='Assistant')refreshEngine();if(p==='Analytics')refreshReport()}
 function aiPanel(){
  const ready=status?.ready;const provider=ready?'Local · '+esc(status.model):'Engine offline';
  return '<section class="panel ai-panel"><div class="panel-head"><div><span class="eyebrow">PRIVATE WORKSPACE INTELLIGENCE</span><h2>Ask Garden.</h2></div><span class="badge '+(ready?'ready-state':'')+'">'+provider+'</span></div><p class="muted">Work with your saved opportunities and context. All output stays on this machine until you choose to use it.</p><form id="ai-form"><div class="ai-controls"><label class="field">Workflow<select name="kind" id="ai-kind" '+(aiBusy?'disabled':'')+'>'+[['assistant','Ask a question'],['draft','Draft outreach'],['strategy','Plan growth']].map(([v,t])=>'<option value="'+v+'" '+(v===kind?'selected':'')+'>'+t+'</option>').join('')+'</select></label><label class="field" id="ai-lead-wrap" '+(kind==='draft'?'':'hidden')+'>Saved opportunity<select name="leadId" '+(aiBusy?'disabled':'')+'><option value="">Choose a saved lead</option>'+state().leads.filter(x=>!x.sample).map(x=>'<option value="'+esc(x.id)+'" '+(x.id===leadId?'selected':'')+'>'+esc(x.title)+'</option>').join('')+'</select></label></div><label class="field">What would you like to do?<textarea name="prompt" rows="3" maxlength="1600" '+(aiBusy?'disabled':'')+' placeholder="Ask a question or give the agent guidance…">'+esc(prompt)+'</textarea></label><div class="ai-actions"><button class="primary" type="submit" '+(!ready||aiBusy?'disabled':'')+'>'+(aiBusy?'Thinking on your device…':'Generate response')+'</button>'+button('Engine status','refresh-ai')+'</div></form>'+(!ready?'<p class="warning">'+esc(status?.error||engineError||'Checking the local model server…')+'</p>':'')+(engineError&&ready?'<p class="warning">'+esc(engineError)+'</p>':'')+(answer?'<div class="ai-result"><div class="panel-head"><h3>Review generated result</h3><span class="badge">'+esc(result?.adapter||result?.provider||'Local engine')+'</span></div><textarea id="ai-answer" rows="7" aria-label="Editable AI response">'+esc(answer)+'</textarea><div class="ai-actions">'+button('Copy result','copy-ai')+(result?.kind==='draft'?button('Save reviewed draft','save-ai-draft','','primary'):button('Save to planning notes','save-ai-notes'))+'</div><p class="muted">AI can be wrong. Review before saving or sending anywhere.</p></div>':'')+'</section>';
 }
 function analytics(){
  const switches='<div class="segmented">'+[7,30,90].map(n=>'<button type="button" class="filter" data-tool-action="report-range" data-tool-id="'+n+'" aria-pressed="'+(n===range)+'">'+n+'d</button>').join('')+'</div>';
  const heading='<div class="intro"><div><span class="eyebrow">GARDEN / ACTIVITY</span><h1>Growth intelligence.</h1><p>Signals from your own saved records.</p></div>'+switches+'</div>';
  if(!report)return heading+panel('Activity',empty(reportError||'Loading your report…'));
  const r=report,m=r.manualActivity,peak=Math.max(1,...r.trend.map(t=>Math.max(t.created,t.markedSent)));
  const chart=r.trend.map(t=>'<div class="report-day" title="'+esc(t.date)+' — '+t.created+' added / '+t.markedSent+' marked sent"><i style="height:'+Math.max(2,t.created/peak*100)+'%"></i><i style="height:'+Math.max(2,t.markedSent/peak*100)+'%"></i></div>').join('');
  const cards=[['Captured',m.createdInWindow,'Selected period'],['Marked sent',m.markedSentInWindow,'Manually recorded'],['Record quality',r.quality.meanScore===null?'—':r.quality.meanScore+'%','Completeness only'],['Daily goal',r.dailyGoal.markedSent+'/'+r.dailyGoal.target,'Today']].map(x=>'<div class="stat"><span>'+x[0]+'</span><strong>'+x[1]+'</strong><small>'+x[2]+'</small></div>').join('');
  const channel=r.channels.map(c=>'<div class="row"><div><b>'+esc(c.channel)+'</b><small>'+c.total+' tracked · '+c.sentCount+' marked sent</small></div><span class="badge">'+(c.manualSentRate===null?'—':c.manualSentRate+'%')+'</span></div>').join('');
  const tasks=r.nextSteps.slice(0,8).map(x=>'<div class="row"><div><b>'+esc(x.title)+'</b><small>'+esc(x.why)+'</small></div>'+button('Open',x.kind==='task'?'open-plan':x.kind==='competitors'?'open-research':'open-lead',x.id||'')+'</div>').join('');
  return heading+'<div class="stats">'+cards+'</div><section class="panel section-gap"><div class="panel-head"><h2>Activity over time</h2><span class="chart-legend"><span><i></i>Added</span><span><i></i>Marked sent</span></span></div><div class="activity-chart" role="img" aria-label="Daily added and marked-sent activity">'+chart+'</div><div class="chart-caption"><span>'+esc(r.window.from)+'</span><span>'+esc(r.window.asOf)+'</span></div></section><div class="cols section-gap">'+panel('Channel performance',channel+button('Export leads CSV','csv'))+panel('Recommended next steps',tasks||empty('Nothing queued.'))+'</div><p class="muted">'+esc(r.disclaimer)+'</p>';
 }
 function discovery(){
  const rows=results.map((x,i)=>'<article class="lead-card"><div><span class="meta">'+esc(x.channel||x.kind)+' · '+esc(x.date||x.status||'Saved record')+'</span><h2>'+esc(x.title)+'</h2><p class="muted">'+esc(x.notes||x.domain||x.category||'')+'</p>'+(x.source?'<a class="source-link" href="'+esc(x.source)+'" target="_blank" rel="noopener noreferrer">Read public source ↗</a>':'')+'</div><div class="lead-actions">'+(resultQueryMode==='saved'?button('Open',x.kind==='lead'?'open-lead':x.kind==='competitor'?'open-research':'open-plan',x.id):button(state().leads.some(l=>l.source===x.source)?'Saved':'Save opportunity','accept-discovery',String(i),'primary'))+'</div></article>').join('');
  return '<div class="intro"><div><span class="eyebrow">GARDEN / DISCOVERY</span><h1>Find your next conversation.</h1><p>Explore public discussions and the opportunities you already saved.</p></div></div><section class="panel search-hero"><div class="panel-head"><h2>Search discovery</h2><span class="badge">Read only</span></div><form id="discovery-form"><label class="field">Source<select name="source" '+(searchBusy?'disabled':'')+'>'+[['hn','Hacker News'],['github','GitHub issues'],['saved','My saved workspace']].map(([v,t])=>'<option value="'+v+'" '+(v===searchMode?'selected':'')+'>'+t+'</option>').join('')+'</select></label><label class="field">Search terms<input name="query" maxlength="120" '+(searchBusy?'disabled':'')+' required placeholder="e.g. teacher planning tools" value="'+esc(query)+'"></label><button class="primary" type="submit" '+(searchBusy?'disabled':'')+'>'+(searchBusy?'Searching…':'Search')+'</button></form><p class="muted">Public search shares only these search terms with the selected source. Nothing is posted or sent.</p></section>'+(searchError?'<p class="warning">'+esc(searchError)+'</p>':'')+'<div class="lead-list section-gap">'+(rows||panel('Results',empty(searched?'No matching records.':'Find real conversations by searching above.')))+'</div>';
 }
 function agents(){
  return '<div class="intro"><div><span class="eyebrow">GARDEN / AGENTS</span><h1>Specialist workflows.</h1><p>Run focused tasks with your local model and review their outputs.</p></div></div><div class="cols">'+[['assistant','Workspace assistant','Ask questions grounded in your saved records.'],['draft','Outreach writer','Prepare a personal reply to a saved conversation.'],['strategy','Strategy planner','Turn your research and tasks into a practical plan.']].map(([v,t,d])=>'<section class="panel agent-card"><span class="agent-icon">✳</span><h2>'+t+'</h2><p class="muted">'+d+'</p>'+button('Open workflow','agent-mode',v,'primary')+'</section>').join('')+'</div><p class="muted">No workflow is authorized to publish, send messages, or alter your records without your review.</p>';
 }
 async function handleSubmit(e){
  if(e.target.id==='ai-form'){
   e.preventDefault();if(aiBusy)return true;capture();const request={kind,prompt,leadId};aiBusy=true;engineError='';answer='';result=null;redraw('Assistant',false);
   try{result=await runAI(request);result.leadId=request.leadId;answer=result.text}catch(err){engineError=err.message}finally{aiBusy=false;redraw('Assistant',false)}return true;
  }
  if(e.target.id==='discovery-form'){
   e.preventDefault();if(searchBusy)return true;capture();const chosen=searchMode,term=query;resultQueryMode=chosen;searchBusy=true;searchError='';results=[];searched=true;redraw('Discovery',false);
   try{results=chosen==='saved'?await searchSaved(term):(await publicSearch({source:chosen,query:term})).items}catch(err){searchError=err.message}finally{searchBusy=false;redraw('Discovery',false)}return true;
  }return false;
 }
 async function handleClick(b){
  const a=b.dataset.toolAction,id=b.dataset.toolId;if(!a)return false;
  if(a==='report-range'){range=Number(id);await refreshReport()}
  else if(a==='refresh-ai'){capture();await refreshEngine()}
  else if(a==='agent-mode'){kind=id;navigate('Assistant')}
  else if(a==='open-lead')editLead(id);
  else if(a==='open-plan')navigate('Strategy');
  else if(a==='open-research')navigate('Research');
  else if(a==='csv'){const link=document.createElement('a');link.href='/api/leads.csv';link.download='garden-leads.csv';link.click()}
  else if(a==='accept-discovery'){const x=results[Number(id)];if(x&&!state().leads.some(l=>l.source===x.source)){await commit(upsertLead(state(),{title:x.title,channel:x.channel,source:x.source,notes:x.notes,draft:'',status:'New'}))}}
  else if(a==='copy-ai'){capture();try{await navigator.clipboard.writeText(answer);notify('Result copied.')}catch{document.querySelector('#ai-answer')?.select()}}
  else if(a==='save-ai-draft'){capture();if(result?.revision!==currentRevision()){notify('Workspace changed. Generate again before saving.');return true}const l=state().leads.find(x=>x.id===result?.leadId);if(l&&confirm('Replace the saved draft with this reviewed result?')){const ok=await commit(upsertLead(state(),{...l,draft:answer,status:'Drafting'}));if(ok)result.revision=currentRevision()}}
  else if(a==='save-ai-notes'){capture();if(result?.revision!==currentRevision()){notify('Workspace changed. Generate again before saving.');return true}if(confirm('Replace planning notes with this reviewed result?')){const ok=await commit(updatePreferences(state(),{notes:answer}));if(ok)result.revision=currentRevision()}}
  return true;
 }
 function handleChange(el){if(el.id==='ai-kind'){capture();const wrap=document.querySelector('#ai-lead-wrap');if(wrap)wrap.hidden=kind!=='draft'}}
 return {aiPanel,analytics,discovery,agents,enter,handleSubmit,handleClick,handleChange,capture};
}
