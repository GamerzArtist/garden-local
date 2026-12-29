import {randomUUID} from 'node:crypto';
const err=(status,message)=>Object.assign(new Error(message),{status});
const parse=x=>x?{id:x.id,createdAt:x.created_at,report:JSON.parse(x.report)}:null;
export class AuditStore {
 constructor(db){this.db=db;db.exec('CREATE TABLE IF NOT EXISTS garden_site_audits(id TEXT PRIMARY KEY NOT NULL,created_at TEXT NOT NULL,report TEXT NOT NULL); CREATE INDEX IF NOT EXISTS garden_site_audits_created ON garden_site_audits(created_at DESC);')}
 list(){return this.db.prepare('SELECT id,created_at,report FROM garden_site_audits ORDER BY created_at DESC,rowid DESC LIMIT 50').all().map(parse)}
 save(report){const payload=JSON.stringify(report);if(!payload||Buffer.byteLength(payload)>128*1024)throw err(400,'Audit result too large.');const id=randomUUID(),createdAt=new Date().toISOString();const r=this.db.prepare('INSERT INTO garden_site_audits (id,created_at,report) SELECT ?,?,? WHERE (SELECT count(*) FROM garden_site_audits)<50').run(id,createdAt,payload);if(!r.changes)throw err(409,'Audit history is full. Remove an old snapshot first.');return {id,createdAt,report}}
 remove(id){if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw err(400,'Invalid audit ID.');return Boolean(this.db.prepare('DELETE FROM garden_site_audits WHERE id=?').run(id).changes)}
}
