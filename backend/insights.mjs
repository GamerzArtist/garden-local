/** Garden Local reporting over user-saved records only. No website scan, external discovery,
 * message delivery, audience analytics or actual conversion claims. Pure and deterministic. */
import {STATUSES,dateKey} from '../dist/app/state.mjs';

const channels=['Reddit','LinkedIn','X','TikTok','Instagram','Hacker News','GitHub','Other'];
const own=s=>Array.isArray(s?.leads)?s.leads.filter(x=>x&&x.sample!==true):[];
const tasks=s=>Array.isArray(s?.tasks)?s.tasks.filter(Boolean):[];
const competitors=s=>Array.isArray(s?.competitors)?s.competitors.filter(Boolean):[];
const clean=v=>typeof v==='string'?v.trim():'';
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const sentDate=l=>l.status==='Sent'?(validDate(l.sentDate)?l.sentDate:validDate(l.date)?l.date:''):'';
const percent=(n,d)=>d?Math.round(n/d*1000)/10:null;
const channel=l=>channels.includes(l.channel)?l.channel:'Other';
const words=v=>clean(v).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
const norm=v=>words(v).join(' ');
function validSource(v){try{const u=new URL(v);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&!!u.hostname}catch{return false}}
function dayShift(day,offset){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10)}
function range(opts={}){const days=Number(opts.days??30),asOf=opts.asOf??dateKey();if(!Number.isInteger(days)||days<1||days>365||!validDate(asOf))throw new RangeError('Use 1–365 days and a valid local calendar date.');return {days,asOf,from:dayShift(asOf,1-days)}}
const inRange=(d,r)=>validDate(d)&&d>=r.from&&d<=r.asOf;
function bucket(rows){const byStatus=Object.fromEntries(STATUSES.map(s=>[s,0]));for(const l of rows)if(l.status in byStatus)byStatus[l.status]++;const draftCount=rows.filter(l=>clean(l.draft)).length;const sentCount=byStatus.Sent;return {total:rows.length,byStatus,draftCount,readyCount:byStatus.Ready,sentCount,manualSentRate:percent(sentCount,rows.length)}}

/** Checks local completeness, not lead credibility, market relevance, or real conversion probability. */
export function auditOpportunity(lead){
 const title=clean(lead?.title),notes=clean(lead?.notes),draft=clean(lead?.draft),source=clean(lead?.source),status=clean(lead?.status);
 const flags=[];let score=0;
 function check(ok,weight,code,action){if(ok)score+=weight;else flags.push({code,action,weight})}
 check(title.length>=8,15,'short-title','Describe the actual opportunity.');
 check(validSource(source),25,'missing-source','Add a verified public source URL.');
 check(notes.length>=20,25,'thin-notes','Add specific context or the buyer’s actual need.');
 check(draft.length>=20,25,'thin-draft','Write a thoughtful, specific draft.');
 check(!['Ready','Sent'].includes(status)||!!draft,10,'status-without-draft','Ensure the local status matches the prepared reply.');
 return {id:lead?.id??null,score,maxScore:100,flags,assessment:'Local record completeness only'};
}

/** Rank next actions by transparent workload and information quality rules. */
export function nextSteps(state,{limit=20}={}){
 if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Limit must be 1–100.');
 let list=[];
 for(const l of own(state)){
  if(['Sent','Archived'].includes(l.status))continue;
  const audit=auditOpportunity(l);
  if(l.status==='Ready'&&clean(l.draft))list.push({kind:'review',id:l.id,title:l.title,priority:100,why:'Marked ready with a saved draft; review before manual sending.'});
  else if(!clean(l.draft))list.push({kind:'draft',id:l.id,title:l.title,priority:75,why:'No saved draft; write a response using verified context.'});
  else list.push({kind:'review',id:l.id,title:l.title,priority:60,why:'Draft exists; review its specificity and set a local status.'});
  if(audit.flags.some(f=>['missing-source','thin-notes'].includes(f.code)))list.push({kind:'research',id:l.id,title:l.title,priority:65,why:'A source link or meaningful contextual notes are missing.'});
 }
 for(const t of tasks(state))if(!t.done)list.push({kind:'task',id:t.id,title:t.title,priority:50,why:'An unfinished strategy task.'});
 if(!competitors(state).length)list.push({kind:'competitors',id:null,title:'Record one competing alternative',priority:45,why:'No competitor context has been recorded.'});
 return list.sort((a,b)=>b.priority-a.priority||String(a.title).localeCompare(String(b.title))||String(a.id).localeCompare(String(b.id))).slice(0,limit);
}

/** Main report. A manual sent event uses saved sentDate (legacy fallback date), while pipeline states are current snapshots. */
export function buildInsights(state,options={}){
 const window=range(options),rows=own(state),created=rows.filter(l=>inRange(l.date,window)),sent=rows.filter(l=>inRange(sentDate(l),window));
 const channelStats=channels.map(c=>{
  const records=rows.filter(l=>channel(l)===c),createdInWindow=created.filter(l=>channel(l)===c),sentInWindow=sent.filter(l=>channel(l)===c);
  return {channel:c,...bucket(records),createdInWindow:createdInWindow.length,sentInWindow:sentInWindow.length};
 });
 const trend=Array.from({length:window.days},(_,i)=>{const date=dayShift(window.from,i);return {date,created:created.filter(l=>l.date===date).length,markedSent:sent.filter(l=>sentDate(l)===date).length}});
 const rawGoal=Number(state?.prefs?.dailyGoal),goal=Number.isInteger(rawGoal)&&rawGoal>=1&&rawGoal<=99?rawGoal:3;
 const g=trend.find(x=>x.date===window.asOf)?.markedSent||0;
 const qualityRows=rows.map(auditOpportunity),flags={};for(const a of qualityRows)for(const f of a.flags)flags[f.code]=(flags[f.code]||0)+1;
 const p=bucket(rows),cohort=bucket(created),t=tasks(state),c=competitors(state);
 return {
  scope:'saved-records-only',disclaimer:'These are current manually saved records. Marked sent is not proof of delivery or conversion. No live traffic, outreach, conversion, AI visibility, or provider data is measured.',
  window,pipeline:p,channels:channelStats,trend,
  manualActivity:{createdInWindow:created.length,markedSentInWindow:sent.length,cohortSize:cohort.total,cohortCurrentMarkedSent:cohort.sentCount,cohortManualSentRate:cohort.manualSentRate,actualConversion:null},
  dailyGoal:{date:window.asOf,target:goal,markedSent:g,remaining:Math.max(0,goal-g),progressPercent:Math.min(100,percent(g,goal)),daysMeetingCurrentTarget:trend.filter(v=>v.markedSent>=goal).length},
  tasks:{total:t.length,completed:t.filter(v=>v.done===true).length,pending:t.filter(v=>v.done!==true).length},
  competitorCount:c.length,quality:{recordCount:qualityRows.length,meanScore:qualityRows.length?Math.round(qualityRows.reduce((sum,v)=>sum+v.score,0)/qualityRows.length):null,flagCounts:flags,items:qualityRows},
  nextSteps:nextSteps(state)
 };
}

/** Search saved opportunities, competitor notes and tasks; rank exact/term matches, never live discovery. */
export function discoverRecords(state,{query='',kind='all',channel:filterChannel='',status='',limit=25}={}){
 if(!['all','lead','competitor','task'].includes(kind)||!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError('Invalid search kind or limit.');
 const q=clean(query).slice(0,500),terms=[...new Set(words(q))].slice(0,32),phrase=norm(q),out=[];
 function rank(v,fields){let total=0,hits=new Set();for(const [name,value,weight] of fields){const normalized=norm(value);if(!normalized)continue;const tokens=new Set(normalized.split(' '));for(const term of terms){if(tokens.has(term)){hits.add(term);total+=weight}else if(term.length>=4&&normalized.includes(term)){hits.add(term);total+=weight*.35}}if(phrase&&terms.length>1&&normalized.includes(phrase))total+=weight*1.75}if(terms.length&&hits.size===0)return;out.push({...v,score:Math.round(total*10)/10,matchedTerms:[...hits]})}
 if(kind==='all'||kind==='lead')for(const l of own(state)){if(filterChannel&&channel(l)!==filterChannel)continue;if(status&&l.status!==status)continue;rank({kind:'lead',id:l.id,title:l.title,channel:channel(l),status:l.status,date:l.date},[['title',l.title,8],['channel',l.channel,3],['notes',l.notes,4],['draft',l.draft,2],['source',l.source,1]])}
 if(!filterChannel&&!status&&(kind==='all'||kind==='competitor'))for(const c of competitors(state))rank({kind:'competitor',id:c.id,title:c.name,domain:c.domain},[['name',c.name,8],['domain',c.domain,5],['notes',c.notes,4]]);
 if(!filterChannel&&!status&&(kind==='all'||kind==='task'))for(const t of tasks(state))rank({kind:'task',id:t.id,title:t.title,category:t.category,done:t.done},[['title',t.title,8],['category',t.category,4]]);
 out.sort((a,b)=>b.score-a.score||String(b.date??'').localeCompare(String(a.date??''))||String(a.title).localeCompare(String(b.title))||String(a.id).localeCompare(String(b.id)));
 return {scope:'saved-records-only',query:q,total:out.length,results:out.slice(0,limit)};
}

/** RFC4180-shaped CSV; all user-controlled cells safely neutralize spreadsheet-formula prefixes. */
export function exportLeadsCSV(state,{includeSamples=false}={}){
 const cell=v=>{let s=String(v??'');if(/^[\s\u0000-\u001f]*[=+\-@]/u.test(s)||/^[\t\r\n]/u.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
 const headers=['id','channel','title','source','notes','draft','status','date','sentDate','sample'];
 const rows=includeSamples&&Array.isArray(state?.leads)?state.leads.filter(Boolean):own(state);
 return [headers.map(cell).join(','),...rows.map(l=>headers.map(h=>cell(h==='sample'?(l.sample===true?'true':'false'):h==='sentDate'?sentDate(l):l[h])).join(','))].join('\r\n')+'\r\n';
}
