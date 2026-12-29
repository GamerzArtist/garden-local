const api='/api/workspace';
let revision,token;
async function request(url,options){const response=await fetch(url,{...options,cache:'no-store'});let data;try{data=await response.json()}catch{throw new Error('Garden backend is unavailable. Start the local server and reload.')}if(!response.ok)throw new Error(data.error||'Could not save workspace.');return data}
export async function connect(){const data=await request(api);revision=data.revision;token=data.token;return data}
export async function storeWorkspace(state){if(!token)throw new Error('Garden backend is offline. Start it and reload.');const data=await request(api,{method:'PUT',headers:{'Content-Type':'application/json','X-Garden-Token':token},body:JSON.stringify({revision,state})});revision=data.revision;return data.state}

export async function getNextActions(){const queue=await request('/api/next-actions');if(queue.revision!==revision)throw Error('Another tab changed the workspace. Reload for the latest queue.');return queue}
