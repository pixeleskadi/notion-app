const { randomUUID, randomBytes, createHash, createCipheriv, createDecipheriv } = require('node:crypto');
const hash = value => createHash('sha256').update(value).digest('hex');
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function text(value, max = 1000) { if (typeof value !== 'string' || !value.trim() || value.length > max) fail('Invalid text'); return value.trim(); }
function plain(value) { return String(value || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').slice(0, 2000); }
function seal(value) {
  const iv = randomBytes(12), key = createHash('sha256').update(String(process.env.JWT_SECRET)).digest();
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, cipher.update(value), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}
function unseal(value) {
  const b = Buffer.from(value, 'base64url'), decipher = createDecipheriv('aes-256-gcm', createHash('sha256').update(String(process.env.JWT_SECRET)).digest(), b.subarray(0,12));
  decipher.setAuthTag(b.subarray(-16)); return Buffer.concat([decipher.update(b.subarray(12,-16)),decipher.final()]).toString();
}
function createService(db, access) {
  if(!process.env.JWT_SECRET || process.env.JWT_SECRET.length<32)fail("Workspace encryption key is not configured",503);
  db.exec(`CREATE TABLE IF NOT EXISTS jarvis_connections (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), auth_version INTEGER NOT NULL,
    token_hash TEXT UNIQUE NOT NULL, root_id TEXT NOT NULL REFERENCES pages(id), tasks_id TEXT NOT NULL REFERENCES pages(id),
    source_ids TEXT NOT NULL, capture INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS jarvis_pairings (device_hash TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL, credential TEXT);
  CREATE TABLE IF NOT EXISTS jarvis_records (connection_id TEXT NOT NULL REFERENCES jarvis_connections(id), kind TEXT NOT NULL,
    record_key TEXT NOT NULL, target_id TEXT NOT NULL, digest TEXT, PRIMARY KEY(connection_id,kind,record_key));`);
  const requireOwner = (userId,id) => { const a=access(db,userId,id); if (!a.canManage || a.page?.owner_id!==userId || a.page?.sharing!=='private') fail('Choose an owned private page',403); return a; };
  const page = (userId,title,parent=null) => { const id=randomUUID();db.prepare('INSERT INTO pages(id,title,type,parent_id,owner_id,sharing) VALUES(?,?,\'page\',?,?,\'private\')').run(id,title,parent,userId);return id; };
  function pairingStart() {
    db.prepare('DELETE FROM jarvis_pairings WHERE expires<?').run(Date.now());
    if(db.prepare('SELECT COUNT(*) AS n FROM jarvis_pairings').get().n>=20)fail('Too many pending connections',429);
    const device=randomBytes(32).toString('base64url'),code=randomBytes(6).toString('hex').toUpperCase();
    db.prepare('INSERT INTO jarvis_pairings(device_hash,code,expires) VALUES(?,?,?)').run(hash(device),code,Date.now()+600000);
    return {deviceCode:device,userCode:code,expiresIn:600};
  }
  function approve(userId,input) {
    if(input.consent!==true)fail('Explicit consent is required');
    const code=text(input.code,20).toUpperCase(), ids=input.sourceIds??[];
    if(!Array.isArray(ids)||ids.length>30||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=='string'))fail('Select at most 30 source pages');
    return db.transaction(()=>{
      const pair=db.prepare('SELECT * FROM jarvis_pairings WHERE code=? AND expires>? AND credential IS NULL').get(code,Date.now());if(!pair)fail('Pairing code expired or used',404);
      for(const id of ids)requireOwner(userId,id);
      const user=db.prepare('SELECT auth_version FROM users WHERE id=?').get(userId);if(!user)fail('Unauthorized',401);
      const rootId=page(userId,'JARVIS — Today'),tasksId=page(userId,'Captured plans',rootId),id=randomUUID(),token=randomBytes(32).toString('base64url');
      db.prepare('INSERT INTO jarvis_connections(id,user_id,auth_version,token_hash,root_id,tasks_id,source_ids,capture,expires) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(id,userId,user.auth_version||0,hash(token),rootId,tasksId,JSON.stringify(ids),input.capture===true?1:0,Date.now()+90*86400000);
      const credential={connectionId:id,token,rootId,tasksId};
      db.prepare('UPDATE jarvis_pairings SET credential=? WHERE device_hash=?').run(seal(JSON.stringify(credential)),pair.device_hash);
      return {connectionId:id,rootId,tasksId};
    })();
  }
  function poll(device) {
    if(typeof device!=='string'||device.length>100)fail('Invalid pairing',401);
    return db.transaction(()=>{
      const row=db.prepare('SELECT * FROM jarvis_pairings WHERE device_hash=? AND expires>?').get(hash(device),Date.now());if(!row)fail('Pairing expired',410);
      if(!row.credential)return {pending:true};
      const result=JSON.parse(unseal(row.credential));db.prepare('DELETE FROM jarvis_pairings WHERE device_hash=?').run(row.device_hash);return result;
    })();
  }
  function authenticate(token) {
    if(typeof token!=='string'||token.length>100)fail('Unauthorized',401);
    const c=db.prepare('SELECT c.* FROM jarvis_connections c JOIN users u ON u.id=c.user_id AND COALESCE(u.auth_version,0)=c.auth_version WHERE token_hash=? AND revoked=0 AND expires>?').get(hash(token),Date.now());
    if(!c)fail('Connection expired or revoked',401);
    requireOwner(c.user_id,c.root_id);return c;
  }
  function source(c,id) {
    if(![c.root_id,c.tasks_id,...JSON.parse(c.source_ids)].includes(id))fail('Page outside connection scope',403);
    const a=access(db,c.user_id,id);if(!a.canRead || a.page?.sharing!=='private' || a.page?.owner_id!==c.user_id)fail('Source permission changed',403);return a.page;
  }
  function snapshot(c) {
    const projects=[],tasks=[];let truncated=false;
    for(const id of [c.tasks_id,...JSON.parse(c.source_ids)]) {
      const p=source(c,id);projects.push({id:p.id,title:p.title,revision:p.revision,updatedAt:p.updated_at});
      const blocks=db.prepare("SELECT id,content FROM blocks WHERE page_id=? AND type='checklist' ORDER BY position,id LIMIT 201").all(id);
      if(blocks.length>200)truncated=true;
      for(const b of blocks.slice(0,200)){if(tasks.length>=500){truncated=true;break;}let v;try{v=JSON.parse(b.content)}catch{v={text:b.content}};tasks.push({id:b.id,pageId:id,title:plain(typeof v==='object'?v?.text:v),done:!!v?.checked});}
      if(p.type==='database') {
        const props=db.prepare("SELECT id,name,type FROM db_properties WHERE database_id=? AND type IN ('checkbox','date','status','select')").all(id);
        const done=props.filter(x=>x.type==='checkbox'&&/^(done|completed)$/i.test(x.name));
        const rows=db.prepare("SELECT r.id,r.page_id,r.cells,p.title FROM db_rows r JOIN pages p ON p.id=r.page_id WHERE r.database_id=? AND p.trashed_at IS NULL ORDER BY r.position,r.id LIMIT 201").all(id);
        if(rows.length>200)truncated=true;
        for(const row of rows.slice(0,200)) {
          if(!access(db,c.user_id,row.page_id).canRead)continue;
          if(tasks.length>=500){truncated=true;break;}
          let cells;try{cells=JSON.parse(row.cells)}catch{cells={}}
          tasks.push({id:row.id,pageId:row.page_id,sourcePageId:id,title:plain(row.title),done:done.length===1?cells[done[0].id]===true:null,
            fields:props.map(prop=>({name:prop.name,type:prop.type,value:cells[prop.id]??null}))});
        }
      }
    }
    return {truncated,connectionId:c.id,rootId:c.root_id,captureEnabled:!!c.capture,projects,tasks,generatedAt:new Date().toISOString(),sources:{workspace:'connected',calendar:'not connected to this bridge',obsidian:'not configured in this connection',anki:'not connected'}};
  }
  function capture(c,input) {
    if(!c.capture)fail('Task capture is not approved',403);
    const title=text(input.title,500),key=text(input.key,120);source(c,c.tasks_id);
    if(!access(db,c.user_id,c.tasks_id).canEdit)fail('Captured plans page is locked',403);
    return db.transaction(()=>{
      const previous=db.prepare("SELECT * FROM jarvis_records WHERE connection_id=? AND kind='task' AND record_key=?").get(c.id,key);
      if(previous){if(previous.digest!==hash(title))fail('Idempotency key already used for different content',409);const b=db.prepare('SELECT page_id FROM blocks WHERE id=?').get(previous.target_id);if(!b||b.page_id!==c.tasks_id)fail('Captured task was removed',409);return {id:previous.target_id,created:false};}
      const id=randomUUID(),pos=db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS p FROM blocks WHERE page_id=?').get(c.tasks_id).p;
      db.prepare("INSERT INTO blocks(id,page_id,type,content,position) VALUES(?,?,'checklist',?,?)").run(id,c.tasks_id,JSON.stringify({text:title.replace(/[<>&]/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[x])),checked:false}),pos);
      db.prepare("UPDATE pages SET revision=revision+1,updated_at=? WHERE id=?").run(new Date().toISOString(),c.tasks_id);
      db.prepare("INSERT INTO jarvis_records VALUES(?,'task',?,?,?)").run(c.id,key,id,hash(title));return {id,created:true};
    })();
  }
  function navigation(c,key,target) {
    if(db.prepare("SELECT 1 FROM jarvis_records WHERE connection_id=? AND kind='navigation' AND record_key=?").get(c.id,key))return;
    const id=randomUUID(),position=db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS p FROM blocks WHERE page_id=?').get(c.root_id).p;
    db.prepare("INSERT INTO blocks(id,page_id,type,content,position) VALUES(?,?,'subpage',?,?)").run(id,c.root_id,JSON.stringify({subPageId:target}),position);
    db.prepare("INSERT INTO jarvis_records VALUES(?,'navigation',?,?,NULL)").run(c.id,key,id);
    db.prepare('UPDATE pages SET revision=revision+1,updated_at=? WHERE id=?').run(new Date().toISOString(),c.root_id);
  }
  function briefing(c,input) {
    const date=text(input.date,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date+'T00:00:00Z'))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date)fail('Invalid date');
    source(c,c.root_id);if(!access(db,c.user_id,c.root_id).canEdit)fail('Dashboard is locked',403);
    const state=snapshot(c),pending=state.tasks.filter(x=>!x.done),lines=[`Daily brief — ${date}`,`${pending.length} tasks not marked complete in approved workspace pages.${state.truncated?" Source results are truncated; inspect the workspace for the complete list.":""}`,...pending.slice(0,10).map(x=>'- '+x.title),'Calendar and Anki are not connected to this briefing. Obsidian note content is not automatically included. No deadlines, project completion or calendar commitments are inferred.','Study and paper-submission routines remain paused unless separately resumed.'];
    const content=lines.join('\n'),digest=hash(content);
    return db.transaction(()=>{
      let r=db.prepare("SELECT * FROM jarvis_records WHERE connection_id=? AND kind='brief' AND record_key=?").get(c.id,date);
      if(r){const target=sourcePageForBrief(c,r.target_id);if(!target)fail('Briefing page moved, removed, shared or locked',409);if(r.digest===digest){navigation(c,'tasks',c.tasks_id);navigation(c,'brief:'+date,r.target_id);return {pageId:r.target_id,changed:false};}}
      const target=r?.target_id||page(c.user_id,'Daily brief — '+date,c.root_id);
      // Only the integration-owned block is updated; user-added blocks are retained.
      const record=db.prepare("SELECT * FROM jarvis_records WHERE connection_id=? AND kind='brief-block' AND record_key=?").get(c.id,date);
      const escaped=content.replace(/[<>&]/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[x])).replace(/\n/g,'<br>');
      if(record){const block=db.prepare('SELECT page_id,content FROM blocks WHERE id=?').get(record.target_id);if(!block||block.page_id!==target)fail('Generated brief block removed or moved',409);if(record.digest!==hash(block.content))fail('Generated brief was edited; preserve it and review manually',409);const json=JSON.stringify(escaped);db.prepare('UPDATE blocks SET content=?,updated_at=? WHERE id=?').run(json,new Date().toISOString(),record.target_id);db.prepare("UPDATE jarvis_records SET digest=? WHERE connection_id=? AND kind='brief-block' AND record_key=?").run(hash(json),c.id,date);}
      else {const id=randomUUID(),json=JSON.stringify(escaped);db.prepare("INSERT INTO blocks(id,page_id,type,content,position) VALUES(?,?,'text',?,0)").run(id,target,json);db.prepare("INSERT INTO jarvis_records VALUES(?,'brief-block',?,?,?)").run(c.id,date,id,hash(json));}
      db.prepare('UPDATE pages SET revision=revision+1,updated_at=? WHERE id=?').run(new Date().toISOString(),target);
      db.prepare("INSERT INTO jarvis_records VALUES(?,'brief',?,?,?) ON CONFLICT(connection_id,kind,record_key) DO UPDATE SET digest=excluded.digest").run(c.id,date,target,digest);
      navigation(c,'tasks',c.tasks_id);navigation(c,'brief:'+date,target);
      return {pageId:target,changed:true};
    })();
  }
  function sourcePageForBrief(c,id){const a=access(db,c.user_id,id);return a.canEdit&&a.page?.parent_id===c.root_id&&a.page?.owner_id===c.user_id&&a.page?.sharing==='private';}
  function updateSources(userId,id,input) {
    const ids=input?.sourceIds;
    if(input?.consent!==true||!Array.isArray(ids)||ids.length>30||ids.some(x=>typeof x!=='string')||new Set(ids).size!==ids.length)fail('Explicit consent and up to 30 source pages are required');
    return db.transaction(()=>{
      const c=db.prepare('SELECT * FROM jarvis_connections WHERE id=? AND user_id=? AND revoked=0 AND expires>?').get(id,userId,Date.now());if(!c)fail('Connection not found',404);
      for(const sourceId of ids){if([c.root_id,c.tasks_id].includes(sourceId))fail('The integration dashboard is already included');requireOwner(userId,sourceId);}
      db.prepare('UPDATE jarvis_connections SET source_ids=? WHERE id=? AND user_id=?').run(JSON.stringify(ids),id,userId);return {sourceIds:ids};
    })();
  }
  function connections(userId){return db.prepare('SELECT id,root_id,tasks_id,source_ids,capture,expires,revoked FROM jarvis_connections WHERE user_id=?').all(userId).map(c=>({...c,source_ids:JSON.parse(c.source_ids)}));}
  function revoke(userId,id){db.prepare('UPDATE jarvis_connections SET revoked=1 WHERE user_id=? AND id=?').run(userId,id);}
  return {pairingStart,approve,poll,authenticate,snapshot,capture,briefing,connections,revoke,updateSources};
}
module.exports={createService};
