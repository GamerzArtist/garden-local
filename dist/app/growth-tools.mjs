import {createDiscoveryTools} from './discovery-tools.mjs';
import {getAIStatus,runAI,publicSearch,getInsights,searchSaved,currentRevision,getRuns,getRun,deleteRun,getAudits,runAudit,deleteAudit} from './backend.mjs';
import {upsertLead,updatePreferences} from './state.mjs';
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const button=(label,action,id='',cls='ghost')=>'<button type="button" class="'+cls+'" data-tool-action="'+action+'" data-tool-id="'+esc(id)+'">'+label+'</button>';
const panel=(title,content)=>'<section class="panel"><div class="panel-head"><h2>'+title+'</h2></div>'+content+'</section>';
const empty=t=>'<p class="empty">'+esc(t)+'</p>';
export function createGrowthTools(hooks){
 const {state,render,page,navigate,commit,editLead,notify}=hooks;
 let report=null,range=30,reportError='',reportSequence=0;
 const discoveryTools=createDiscoveryTools(hooks);
 let status=null,engineError='',kind='assistant',leadId='',prompt='',answer='',result=null,aiBusy=false;
 let statusSequence=0;

 let auditList=[],activeAudit=null,auditMode='public',auditUrl=null,auditHtml='',auditBusy=false,auditError='',auditLoaded=false,auditSeq=0;
 let history={runs:[],total:0,limit:12,offset:0},historyError='',historySequence=0,historyLoading=false;
 function capture(){const a=document.querySelector('#ai-form');if(a&&!aiBusy){const d=new FormData(a);kind=String(d.get('kind')||'assistant');leadId=String(d.get('leadId')||'');prompt=String(d.get('prompt')||'')}const out=document.querySelector('#ai-answer');if(out)answer=out.value;discoveryTools.capture();const af=document.querySelector('#audit-form');if(af&&!auditBusy){const d=new FormData(af);auditMode=String(d.get('mode')||'public');auditUrl=String(d.get('url')||'');auditHtml=String(d.get('html')||'')}}
 function redraw(target,captureInputs=true){if(page()===target){if(captureInputs)capture();render()}}
 async function refreshEngine(){const i=++statusSequence;try{const x=await getAIStatus();if(i!==statusSequence)return;status=x;engineError=''}catch(e){if(i!==statusSequence)return;status=null;engineError=e.message}redraw('Assistant')}
 async function refreshReport(){const i=++reportSequence;report=null;reportError='';redraw('Analytics');try{const r=await getInsights(range);if(i!==reportSequence)return;report=r}catch(e){if(i!==reportSequence)return;reportError=e.message}redraw('Analytics')}
 async function refreshHistory(offset=history.offset,refresh=true){
  const i=++historySequence;historyLoading=true;historyError='';try{const next=await getRuns(offset);if(i!==historySequence)return;history=next}catch(e){if(i!==historySequence)return;historyError=e.message}finally{if(i===historySequence){historyLoading=false;if(refresh&&['Assistant','Agents'].includes(page()))redraw(page())}}
 }
 function enter(p){if(p==='Assistant'){refreshEngine();refreshHistory(0)}if(p==='Agents')refreshHistory(0);if(p==='Analytics')refreshReport();if(p==='Research')refreshAudits();if(p==='Discovery')discoveryTools.enter()}
 function historyPanel(){
  const rows=history.runs.map(x=>{
    const date=new Date(x.createdAt).toLocaleString();
    const title=x.kind==='draft'?'Outreach draft':x.kind==='strategy'?'Growth plan':'Workspace assistant';
    return '<div class="run-row"><div><div class="run-meta"><span class="badge run-'+esc(x.status)+'">'+esc(x.status)+'</span><small>'+esc(date)+'</small></div><b>'+esc(title)+'</b><p>'+esc((x.prompt||x.error||'No additional guidance').slice(0,110))+'</p></div><div class="run-actions">'+(x.status==='succeeded'?button('Review','load-run',x.id):'')+(x.status!=='pending'?button('Remove','delete-run',x.id,'subtle-button'):'')+'</div></div>';
  }).join('');
  return '<section class="panel run-panel section-gap"><div class="panel-head"><div><h2>Run history</h2><p class="muted">Saved on this device. Your prompts and generated results stay in the local database.</p></div><span class="badge">'+history.total+'</span></div>'+(historyError?'<p class="warning">'+esc(historyError)+'</p>':'')+(rows||empty(historyLoading?'Loading history…':'No runs yet. Start a workflow above.'))+'<div class="run-footer">'+(history.offset>0?button('Previous','history-page',String(Math.max(0,history.offset-history.limit))):'')+(history.offset+history.limit<history.total?button('Next','history-page',String(history.offset+history.limit)):'')+button('Refresh','refresh-history','','ghost')+'</div></section>';
 }
 async function refreshAudits(){
  const seq=++auditSeq;try{const x=await getAudits();if(seq!==auditSeq)return;auditList=x.audits||[];auditLoaded=true;if(!activeAudit||!auditList.some(y=>y.id===activeAudit.id))activeAudit=auditList[0]||null}catch(e){if(seq!==auditSeq)return;auditError=e.message}redraw('Research')
 }
 function auditPanel(){
  const active=activeAudit?.report, history=auditList.filter(x=>x.id!==activeAudit?.id), url=auditUrl??(state().project.domain==='acorn.example'?'':state().project.domain);
  const source=active?.source==='public-https'?'Live public HTTPS':'Pasted HTML';
  const line=(label,value)=>'<div class="audit-row"><span>'+label+'</span><b>'+esc(value||'Not found')+'</b></div>';
  const prev=active?.url?history.find(x=>x.report?.url===active.url&&x.createdAt<activeAudit.createdAt):null;
  const keys=['title','metaDescription','canonical','htmlLang','h1Count'];
  const delta=prev?keys.filter(k=>JSON.stringify(prev.report[k])!==JSON.stringify(active[k])):[];
  const result=active?'<div class="audit-results"><div class="panel-head"><div><span class="eyebrow">'+esc(source)+'</span><h2>'+esc(active.title||'Metadata snapshot')+'</h2><p class="muted">'+esc(active.finalUrl||active.url||'Local HTML')+' · '+esc(new Date(activeAudit.createdAt).toLocaleString())+'</p></div><span class="badge">'+esc(active.httpStatus?'HTTP '+active.httpStatus:'Local parse')+'</span></div><div class="audit-summary">'+[['Title',active.title?'Present':'Missing'],['Description',active.metaDescription?'Present':'Missing'],['H1 headings',String(active.h1Count||0)],['Canonical',active.canonical?'Present':'Missing']].map(([k,v])=>'<div class="audit-mini"><small>'+k+'</small><strong>'+v+'</strong></div>').join('')+'</div><div class="audit-facts">'+line('Page title',active.title)+line('Description',active.metaDescription)+line('Canonical',active.canonical)+line('Language',active.htmlLang)+line('Robots meta',active.robotsMeta?.map(x=>x.name+': '+x.content).join(' | '))+line('H1 text',active.h1?.join(' | '))+Object.entries(active.headers||{}).map(([k,v])=>line(k,v)).join('')+'</div>'+(prev?'<p class="muted">Compared with '+esc(new Date(prev.createdAt).toLocaleString())+': '+(delta.length?esc(delta.join(', ')+' changed'):'metadata unchanged')+'.</p>':'')+'<p class="muted">'+esc((active.limitations||[]).join(' '))+'</p><div class="ai-actions">'+button('Copy audit','copy-audit')+button('Remove snapshot','remove-audit',activeAudit.id,'subtle-button')+'</div></div>':'';
  const list=auditList.map(x=>'<button type="button" class="audit-snapshot" data-tool-action="view-audit" data-tool-id="'+esc(x.id)+'" aria-pressed="'+(activeAudit?.id===x.id)+'"><b>'+esc(x.report.title||x.report.url||'HTML snapshot')+'</b><small>'+esc(new Date(x.createdAt).toLocaleString())+'</small></button>').join('');
  return '<section class="panel section-gap audit-panel"><div class="panel-head"><div><span class="eyebrow">PUBLIC RESEARCH</span><h2>Website intelligence.</h2><p class="muted">Real static metadata, with a dated local record. No invented search rankings.</p></div><span class="badge">HTTPS only</span></div><form id="audit-form"><div class="ai-controls"><label class="field">Input mode<select name="mode" id="audit-mode" '+(auditBusy?'disabled':'')+'><option value="public" '+(auditMode==='public'?'selected':'')+'>Scan public page</option><option value="html" '+(auditMode==='html'?'selected':'')+'>Inspect pasted HTML</option></select></label><label class="field">Public URL (optional for HTML)<input name="url" maxlength="2048" '+(auditBusy?'disabled':'')+' value="'+esc(url)+'" placeholder="https://example.com/"></label></div><label class="field" id="audit-html-wrap" '+(auditMode==='html'?'':'hidden')+'>Paste public static HTML<textarea name="html" rows="5" '+(auditBusy?'disabled':'')+' maxlength="524288">'+esc(auditHtml)+'</textarea></label><div class="ai-actions"><button class="primary" type="submit" '+(auditBusy?'disabled':'')+'>'+(auditBusy?'Reading page…':'Run metadata audit')+'</button>'+button('Find related repositories','repository-discovery')+'</div></form><p class="muted">Scan makes one bounded request to the typed public HTTPS host (same-host redirects only). Pasted HTML is processed locally, not retained; extracted metadata snapshots stay in this database.</p>'+(auditError?'<p class="warning">'+esc(auditError)+'</p>':'')+result+'<div class="audit-history"><div class="panel-head"><h3>Saved snapshots</h3><span class="badge">'+auditList.length+'</span></div>'+(list||empty(auditLoaded?'No saved snapshots.':'Loading snapshots…'))+'</div></section>';
 }
 function aiPanel(){
  const ready=status?.ready;const provider=ready?'Local · '+esc(status.model):'Engine offline';
  return '<div class="ai-layout"><section class="panel ai-panel"><div class="panel-head"><div><span class="eyebrow">PRIVATE WORKSPACE INTELLIGENCE</span><h2>Ask Garden.</h2></div><span class="badge '+(ready?'ready-state':'')+'">'+provider+'</span></div><p class="muted">Work with your saved opportunities and context. Prompts and results are saved in your private local run history; nothing is sent.</p><form id="ai-form"><div class="ai-controls"><label class="field">Workflow<select name="kind" id="ai-kind" '+(aiBusy?'disabled':'')+'>'+[['assistant','Ask a question'],['draft','Draft outreach'],['strategy','Plan growth']].map(([v,t])=>'<option value="'+v+'" '+(v===kind?'selected':'')+'>'+t+'</option>').join('')+'</select></label><label class="field" id="ai-lead-wrap" '+(kind==='draft'?'':'hidden')+'>Saved opportunity<select name="leadId" '+(aiBusy?'disabled':'')+'><option value="">Choose a saved lead</option>'+state().leads.filter(x=>!x.sample).map(x=>'<option value="'+esc(x.id)+'" '+(x.id===leadId?'selected':'')+'>'+esc(x.title)+'</option>').join('')+'</select></label></div><label class="field">What would you like to do?<textarea name="prompt" rows="3" maxlength="1600" '+(aiBusy?'disabled':'')+' placeholder="Ask a question or give the agent guidance…">'+esc(prompt)+'</textarea></label><div class="ai-actions"><button class="primary" type="submit" '+(!ready||aiBusy?'disabled':'')+'>'+(aiBusy?'Thinking on your device…':'Generate response')+'</button>'+button('Engine status','refresh-ai')+'</div></form>'+(!ready?'<p class="warning">'+esc(status?.error||engineError||'Checking the local model server…')+'</p>':'')+(engineError&&ready?'<p class="warning">'+esc(engineError)+'</p>':'')+(answer?'<div class="ai-result"><div class="panel-head"><h3>Review generated result</h3><span class="badge">'+esc(result?.adapter||result?.provider||'Local engine')+'</span></div><textarea id="ai-answer" rows="7" aria-label="Editable AI response">'+esc(answer)+'</textarea><div class="ai-actions">'+button('Copy result','copy-ai')+(result?.revision!==currentRevision()?'<span class="badge">Older workspace version · regenerate to save</span>':result?.kind==='draft'?button('Save reviewed draft','save-ai-draft','','primary'):button('Save to planning notes','save-ai-notes'))+'</div><p class="muted">AI can be wrong. Review before saving or sending anywhere.</p></div>':'')+'</section>'+historyPanel()+'</div>';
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
 function discovery(){return discoveryTools.view()}
 function agents(){
  return '<div class="intro"><div><span class="eyebrow">GARDEN / AGENTS</span><h1>Specialist workflows.</h1><p>Run focused tasks with your local model and review their outputs.</p></div></div><div class="cols">'+[['assistant','Workspace assistant','Ask questions grounded in your saved records.'],['draft','Outreach writer','Prepare a personal reply to a saved conversation.'],['strategy','Strategy planner','Turn your research and tasks into a practical plan.']].map(([v,t,d])=>'<section class="panel agent-card"><span class="agent-icon">✳</span><h2>'+t+'</h2><p class="muted">'+d+'</p>'+button('Open workflow','agent-mode',v,'primary')+'</section>').join('')+'</div><p class="muted">No workflow is authorized to publish, send messages, or alter your records without your review.</p>'+historyPanel();
 }
 async function handleSubmit(e){
  if(e.target.id==='ai-form'){
   e.preventDefault();if(aiBusy)return true;capture();const request={kind,prompt,leadId};aiBusy=true;engineError='';answer='';result=null;redraw('Assistant',false);
   try{result=await runAI(request);result.leadId=request.leadId;answer=result.text}catch(err){engineError=err.message}finally{aiBusy=false;await refreshHistory(0,false);redraw('Assistant',false)}return true;
  }
  if(e.target.id==='audit-form'){
   e.preventDefault();if(auditBusy)return true;capture();const request={mode:auditMode,url:auditUrl||undefined,html:auditMode==='html'?auditHtml:undefined};auditBusy=true;++auditSeq;auditError='';redraw('Research',false);
   try{const value=await runAudit(request);activeAudit=value;auditList=[value,...auditList.filter(x=>x.id!==value.id)];auditMode=request.mode;auditHtml=''}catch(err){auditError=err.message}finally{auditBusy=false;redraw('Research',false);await refreshAudits()}return true;
  }
  if(e.target.id==='discovery-form'){await discoveryTools.submit(e);return true}return false;
 }
 async function handleClick(b){
  const a=b.dataset.toolAction,id=b.dataset.toolId;if(!a)return false;
  if(a==='report-range'){range=Number(id);await refreshReport()}
  else if(a==='refresh-ai'){capture();await refreshEngine()}
  else if(a==='agent-mode'){kind=id;navigate('Assistant')}
  else if(a==='creator-discovery'||a==='repository-discovery')discoveryTools.openMode(a==='creator-discovery'?'github-users':'github-repos')
  else if(a==='refresh-history'){await refreshHistory(history.offset)}
  else if(a==='history-page'){await refreshHistory(Number(id))}
  else if(a==='load-run'){if(aiBusy){notify('Wait for the active generation.');return true}try{const old=await getRun(id);if(old.status==='succeeded'){if(page()!=='Assistant')navigate('Assistant');capture();kind=old.kind;leadId=old.leadId||'';prompt=old.prompt;answer=old.result||'';result={...old,revision:old.sourceRevision,text:old.result};engineError='';redraw('Assistant',false)}}catch(e){notify(e.message)}}
  else if(a==='delete-run'){if(confirm('Permanently remove this locally stored AI run? This will not delete any saved lead or planning notes.')){try{capture();++historySequence;historyLoading=false;await deleteRun(id);capture();if(result?.runId===id||result?.id===id){answer='';result=null}await refreshHistory(0,false);if(['Assistant','Agents'].includes(page()))redraw(page(),false)}catch(e){notify(e.message)}}}
  else if(a==='view-audit'){capture();activeAudit=auditList.find(x=>x.id===id)||null;redraw('Research',false)}
  else if(a==='remove-audit'){if(confirm('Remove this saved metadata snapshot?')){try{capture();++auditSeq;await deleteAudit(id);capture();auditList=auditList.filter(x=>x.id!==id);if(activeAudit?.id===id)activeAudit=auditList[0]||null;await refreshAudits()}catch(e){notify(e.message)}}}
  else if(a==='copy-audit'){const r=activeAudit?.report;if(r){const value=[r.finalUrl||r.url||'Local HTML','Title: '+(r.title||'Missing'),'Description: '+(r.metaDescription||'Missing'),'Canonical: '+(r.canonical||'Missing'),'H1: '+(r.h1||[]).join(' | '),...(r.limitations||[])].join('\n');try{await navigator.clipboard.writeText(value);notify('Metadata summary copied.')}catch{notify('Clipboard unavailable.')}}}
  else if(a==='open-lead')editLead(id);
  else if(a==='open-plan')navigate('Strategy');
  else if(a==='open-research')navigate('Research');
  else if(a==='csv'){const link=document.createElement('a');link.href='/api/leads.csv';link.download='garden-leads.csv';link.click()}
  else if(await discoveryTools.click(b))return true
  else if(a==='copy-ai'){capture();try{await navigator.clipboard.writeText(answer);notify('Result copied.')}catch{document.querySelector('#ai-answer')?.select()}}
  else if(a==='save-ai-draft'){capture();if(result?.revision!==currentRevision()){notify('Workspace changed. Generate again before saving.');return true}const l=state().leads.find(x=>x.id===result?.leadId);if(l&&confirm('Replace the saved draft with this reviewed result?')){const ok=await commit(upsertLead(state(),{...l,draft:answer,status:'Drafting'}));if(ok)result.revision=currentRevision()}}
  else if(a==='save-ai-notes'){capture();if(result?.revision!==currentRevision()){notify('Workspace changed. Generate again before saving.');return true}if(confirm('Replace planning notes with this reviewed result?')){const ok=await commit(updatePreferences(state(),{notes:answer}));if(ok)result.revision=currentRevision()}}
  return true;
 }
 function handleChange(el){if(discoveryTools.change(el))return;if(el.id==='ai-kind'){capture();const wrap=document.querySelector('#ai-lead-wrap');if(wrap)wrap.hidden=kind!=='draft'}if(el.id==='audit-mode'){capture();const wrap=document.querySelector('#audit-html-wrap');if(wrap)wrap.hidden=auditMode!=='html'}}
 return {aiPanel,analytics,discovery,agents,auditPanel,enter,handleSubmit,handleClick,handleChange,capture};
}
