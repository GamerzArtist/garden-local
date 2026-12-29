import {publicSearch,searchSaved,getRounds,getRound,deleteRound} from './backend.mjs';
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const button=(label,action,id='',cls='ghost')=>'<button type="button" class="'+cls+'" data-tool-action="'+action+'" data-tool-id="'+esc(id)+'">'+label+'</button>';
const labels={hn:'Hacker News',github:'GitHub issues','github-users':'GitHub creators','github-repos':'GitHub repositories',saved:'My saved workspace'};
export function createDiscoveryTools({state,render,page,navigate,editLead,notify,saveDiscoverySelection}){
 let source='hn',query='',resultMode='hn',results=[],searched=false,error='',searchBusy=false,roundSaving=false,activeRound=null,chosen=new Set();
 let history={rounds:[],total:0,limit:12,offset:0},historyError='',seq=0,openSeq=0;
 const saved=x=>Boolean(x?.source&&state().leads.some(l=>l.source===x.source));
 function capture(){const f=document.querySelector('#discovery-form');if(f&&!searchBusy&&!roundSaving){const d=new FormData(f);source=String(d.get('source')||'hn');query=String(d.get('query')||'')}}
 function redraw(keep=true){if(page()==='Discovery'){if(keep)capture();render()}}
 async function refresh(offset=history.offset,draw=true){const id=++seq;try{const v=await getRounds(offset);if(id!==seq)return;history=v;historyError=''}catch(e){if(id!==seq)return;historyError=e.message}if(draw)redraw()}
 function openMode(mode){if(searchBusy||roundSaving){notify('Wait for the active round.');return}++openSeq;source=mode;results=[];activeRound=null;chosen.clear();searched=false;error='';navigate('Discovery')}
 const selected=()=>activeRound?activeRound.items.filter(x=>chosen.has(x.canonicalId)&&!saved(x)):[];
 function historyPanel(){const list=history.rounds.map(x=>'<div class="round-history-row"><button type="button" class="round-open" data-tool-action="open-round" data-tool-id="'+esc(x.id)+'" aria-pressed="'+(activeRound?.id===x.id)+'"><b>'+esc(x.query)+'</b><small>'+esc(labels[x.source]||x.source)+' · '+x.items.length+' results</small><small>'+esc(new Date(x.fetchedAt).toLocaleString())+'</small></button>'+button('Remove','remove-round',x.id,'subtle-button')+'</div>').join('');return '<section class="panel round-history"><div class="panel-head"><div><h2>Discovery rounds</h2><p class="muted">Reopen public searches you ran.</p></div><span class="badge">'+history.total+'</span></div>'+(historyError?'<p class="warning">'+esc(historyError)+'</p>':'')+(list||'<p class="empty">Your public search rounds appear here.</p>')+'<div class="run-footer">'+(history.offset>0?button('Previous','round-page',String(Math.max(0,history.offset-history.limit))):'')+(history.offset+history.limit<history.total?button('Next','round-page',String(history.offset+history.limit)):'')+button('Refresh','refresh-rounds')+'</div></section>'}
 function view(){
  const rows=results.map((x,i)=>{
   const isSaved=saved(x),check=activeRound&&resultMode!=='saved'&&!isSaved?'<label class="round-check"><input type="checkbox" data-result-select="'+esc(x.canonicalId)+'" '+(chosen.has(x.canonicalId)?'checked':'')+' '+(roundSaving?'disabled':'')+' aria-label="Select '+esc(x.title)+'"></label>':'';
   const mono=x.kind==='creator'?'<span class="creator-monogram" aria-hidden="true">'+esc(x.title.slice(0,2).toUpperCase())+'</span>':'';
   const label=esc(x.date||x.status||(x.kind==='creator'?'Public developer profile':x.kind==='repository'?'Public repository':resultMode==='saved'?'Saved record':'Public discussion'));
   const detail=x.kind==='creator'&&resultMode!=='saved'?'Review the developer profile before deciding relevance.':x.notes||x.domain||x.category||'';
   const action=resultMode==='saved'?button('Open',x.kind==='lead'?'round-open-lead':x.kind==='competitor'?'round-open-research':'round-open-plan',x.id):isSaved?'<span class="badge ready-state">Saved</span>':button(x.kind==='creator'?'Save creator':'Save opportunity','accept-discovery',String(i),'primary');
   return '<article class="lead-card round-result">'+check+mono+'<div class="round-result-content"><span class="meta">'+esc(x.channel||x.kind)+' · '+label+'</span><h2>'+esc(x.title)+'</h2><p class="muted">'+esc(detail)+'</p>'+(x.source?'<a class="source-link" href="'+esc(x.source)+'" target="_blank" rel="noopener noreferrer">Open public source</a>':'')+'</div><div class="lead-actions">'+action+'</div></article>';
  }).join('');
  const available=activeRound?activeRound.items.filter(x=>!saved(x)).length:0,count=selected().length;
  const summary=activeRound?'<div class="round-summary"><div><span class="eyebrow">'+esc(labels[activeRound.source]||activeRound.source)+'</span><h2>'+esc(activeRound.query)+'</h2><p class="muted">'+results.length+' results · '+(results.length-available)+' already saved'+(activeRound.incomplete?' · Source returned partial results':'')+'</p></div><div class="round-summary-actions">'+button(count?'Clear selection':'Select unsaved',count?'clear-round-selection':'select-round')+'<button type="button" class="primary" data-tool-action="save-selected-round" '+(!count||roundSaving?'disabled':'')+'>'+(roundSaving?'Saving…':'Save selected ('+count+')')+'</button></div></div>':'';
  return '<div class="intro"><div><span class="eyebrow">GARDEN / DISCOVERY</span><h1>Find your next conversation.</h1><p>Explore discussions, developer profiles, repositories and saved opportunities.</p></div></div><section class="panel search-hero"><div class="panel-head"><h2>Search discovery</h2><span class="badge">Read only</span></div><form id="discovery-form"><label class="field">Source<select name="source" '+(searchBusy||roundSaving?'disabled':'')+'>'+Object.entries(labels).map(([v,t])=>'<option value="'+v+'" '+(v===source?'selected':'')+'>'+t+'</option>').join('')+'</select></label><label class="field">Search terms<input name="query" maxlength="120" '+(searchBusy||roundSaving?'disabled':'')+' required placeholder="e.g. teacher planning tools" value="'+esc(query)+'"></label><button class="primary" type="submit" '+(searchBusy||roundSaving?'disabled':'')+'>'+(searchBusy?'Searching…':'Search')+'</button></form><p class="muted">Public searches send your terms externally and save a local snapshot. Avoid private information. No automated outreach.</p></section>'+(error?'<p class="warning">'+esc(error)+'</p>':'')+'<div class="discovery-layout section-gap"><div>'+summary+'<div class="lead-list">'+(rows||'<section class="panel empty">'+(searched?'No matching records.':'Search for a discussion, creator or repository above.')+'</section>')+'</div></div>'+historyPanel()+'</div>';
 }
 async function submit(e){e.preventDefault();if(searchBusy||roundSaving)return;capture();const mode=source,term=query;resultMode=mode;searchBusy=true;error='';results=[];activeRound=null;chosen.clear();searched=true;++seq;++openSeq;redraw(false);
  try{if(mode==='saved'){results=await searchSaved(term)}else{const response=await publicSearch({source:mode,query:term});activeRound=response.round;results=response.items}}catch(e){error=e.message}finally{searchBusy=false;redraw(false);await refresh(0)}
 }
 async function saveSelection(ids){if(!activeRound||!ids.length||roundSaving||searchBusy)return;capture();roundSaving=true;const id=activeRound.id;++seq;redraw(false);
  try{const out=await saveDiscoverySelection(id,ids);if(activeRound?.id===id){activeRound=out.round;results=out.round.items;for(const key of ids)chosen.delete(key)}await refresh(0,false)}catch(e){notify(e.message)}finally{roundSaving=false;redraw(false)}
 }
 async function click(b){const a=b.dataset.toolAction,id=b.dataset.toolId;
  if(a==='accept-discovery'){const x=results[Number(id)];if(x&&!saved(x)&&activeRound)await saveSelection([x.canonicalId])}
  else if(a==='select-round'){capture();if(activeRound&&!roundSaving)chosen=new Set(activeRound.items.filter(x=>!saved(x)).map(x=>x.canonicalId));redraw(false)}
  else if(a==='clear-round-selection'){capture();if(!roundSaving)chosen.clear();redraw(false)}
  else if(a==='save-selected-round')await saveSelection(selected().map(x=>x.canonicalId))
  else if(a==='refresh-rounds')await refresh();
  else if(a==='round-page')await refresh(Number(id));
  else if(a==='open-round'){if(searchBusy||roundSaving){notify('Wait for the active round.');return true}try{capture();const seqId=++openSeq,r=await getRound(id);if(seqId!==openSeq||page()!=='Discovery')return true;activeRound=r;resultMode=r.source;source=r.source;query=r.query;results=r.items;searched=true;chosen.clear();error='';redraw(false)}catch(e){notify(e.message)}}
  else if(a==='remove-round'){if(searchBusy||roundSaving)return true;if(confirm('Remove this saved round snapshot? Your saved leads will remain.')){try{capture();++seq;++openSeq;await deleteRound(id);capture();if(activeRound?.id===id){activeRound=null;results=[];chosen.clear();searched=false}await refresh(0,false);redraw(false)}catch(e){notify(e.message)}}}
  else if(a==='round-open-lead')editLead(id);else if(a==='round-open-plan')navigate('Strategy');else if(a==='round-open-research')navigate('Research');else return false;
  return true;
 }
 function change(el){if(el.dataset.resultSelect&&activeRound&&!roundSaving){capture();const key=el.dataset.resultSelect,hadFocus=document.activeElement===el;if(el.checked)chosen.add(key);else chosen.delete(key);redraw(false);if(hadFocus)Array.from(document.querySelectorAll('[data-result-select]')).find(x=>x.dataset.resultSelect===key)?.focus({preventScroll:true});return true}return false}
 return {view,capture,submit,click,change,openMode,enter:()=>refresh(0)};
}
