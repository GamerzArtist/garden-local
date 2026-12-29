const api='/api/workspace';
let revision,token;
async function request(url,options){const response=await fetch(url,{...options,cache:'no-store'});let data;try{data=await response.json()}catch{throw new Error('Garden backend is unavailable. Start the local server and reload.')}if(!response.ok)throw new Error(data.error||'Could not save workspace.');return data}
export async function connect(){const data=await request(api);revision=data.revision;token=data.token;return data}
export async function storeWorkspace(state){if(!token)throw new Error('Garden backend is offline. Start it and reload.');const data=await request(api,{method:'PUT',headers:{'Content-Type':'application/json','X-Garden-Token':token},body:JSON.stringify({revision,state})});revision=data.revision;return data.state}

export async function getNextActions(){const queue=await request('/api/next-actions');if(queue.revision!==revision)throw Error('Another tab changed the workspace. Reload for the latest queue.');return queue}

async function post(path,payload){if(!token)throw Error('Garden is not connected. Reload.');return request(path,{method:'POST',headers:{'Content-Type':'application/json','X-Garden-Token':token},body:JSON.stringify(payload)})}
export async function getAIStatus(){return request('/api/ai/status')}
export function currentRevision(){return revision}
export async function runAI(payload){const expected=revision,result=await post('/api/ai/run',{...payload,revision:expected});if(result.revision!==revision)throw Error('Workspace changed during generation. Please run the agent again.');return result}
export async function publicSearch(payload){return post('/api/discovery',payload)}
export async function getInsights(days){const data=await request('/api/insights?days='+days);if(data.revision!==revision)throw Error('Workspace changed. Reload for the latest reports.');return data.report}
export async function searchSaved(q){const data=await request('/api/saved-search?q='+encodeURIComponent(q));if(data.revision!==revision)throw Error('Workspace changed. Reload for the latest results.');return data.results}

function historyRequest(path,method='GET'){if(!token)throw Error('Garden is not connected. Reload.');return request(path,{method,headers:{'X-Garden-Token':token}})}
export function getRuns(offset=0){return historyRequest('/api/ai/runs?limit=12&offset='+offset)}
export function getRun(id){return historyRequest('/api/ai/runs/'+encodeURIComponent(id))}
export function deleteRun(id){return historyRequest('/api/ai/runs/'+encodeURIComponent(id),'DELETE')}

export function getAudits(){return historyRequest('/api/research/audits')}
export function runAudit(payload){return post('/api/research/audit',payload)}
export function deleteAudit(id){return historyRequest('/api/research/audits/'+encodeURIComponent(id),'DELETE')}

export function getRounds(offset=0){return historyRequest('/api/discovery/rounds?limit=12&offset='+offset)}
export function getRound(id){return historyRequest('/api/discovery/rounds/'+encodeURIComponent(id))}
export function deleteRound(id){return historyRequest('/api/discovery/rounds/'+encodeURIComponent(id),'DELETE')}
export async function saveRound(id,canonicalIds){const result=await post('/api/discovery/rounds/'+encodeURIComponent(id)+'/save',{revision,canonicalIds});revision=result.revision;return result}
