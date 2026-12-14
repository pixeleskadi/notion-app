const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'jarvis-http-'));process.env.NOTION_DATA_DIR=root;process.env.JWT_SECRET='synthetic-integration-secret-at-least-32';
const {createApp}=require('../server');const {getDb,closeDb}=require('../db/connection');const jwt=require('jsonwebtoken');
test('real local routes enforce signed-in consent, scoped bearer auth, revocation and CSRF',async()=>{
 const db=getDb();db.prepare("INSERT INTO users(id,username,password_hash) VALUES('test-owner','test-owner','unused')").run();
 const session=jwt.sign({id:'test-owner',username:'test-owner',version:0},process.env.JWT_SECRET);
 const server=createApp().listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 async function req(route,body,token,method='POST',extra={}){const r=await fetch(base+'/api/jarvis'+route,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{}),...extra},body:body?JSON.stringify(body):undefined});return {status:r.status,value:await r.json()}}
 try{
  assert.equal((await req('/snapshot',null,null,'GET')).status,401);
  const pending=(await req('/pair/start',{})).value.data;
  assert.equal((await req('/pair/approve',{code:pending.userCode,consent:true})).status,401);
  const denied=await req('/pair/approve',{code:pending.userCode,consent:true},null,'POST',{Origin:'https://attacker.invalid',Cookie:'notion_session='+session});assert.equal(denied.status,403);
  const approved=await req('/pair/approve',{code:pending.userCode,sourceIds:[],capture:true,consent:true},session);assert.equal(approved.status,200);
  const grant=(await req('/pair/poll',{deviceCode:pending.deviceCode})).value.data;assert.ok(grant.token);
  assert.equal((await req('/snapshot',null,grant.token,'GET')).status,200);
  const task=await req('/tasks',{title:'Synthetic only',key:'synthetic'},grant.token);assert.equal(task.status,200);
  assert.equal((await req('/briefing',{date:'2026-12-05'},grant.token)).status,200);
  assert.equal((await req('/connections/'+grant.connectionId,null,session,'DELETE')).status,200);
  assert.equal((await req('/snapshot',null,grant.token,'GET')).status,401);
  const ui=await fetch(base+'/api/jarvis/connect');assert.equal(ui.status,200);assert.match(await ui.text(),/Approve connection/);
 }finally{await new Promise(r=>server.close(r));closeDb();fs.rmSync(root,{recursive:true,force:true})}
});
