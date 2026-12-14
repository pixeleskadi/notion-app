const path=require("node:path");
const express=require('express');
const {getDb}=require('../db/connection');
const {getAccess}=require('../middleware/access');
const {authenticateToken}=require('../middleware/auth');
const router=express.Router();let service;
let learning;
const s=()=>service||(service=require('../services/jarvisWorkspace').createService(getDb(),getAccess));
const nila = () => {
  s();
  return learning ||= require('../services/nilaStudy').createNilaStudy(getDb(), getAccess);
};
const wrap=fn=>(req,res,next)=>{try{fn(req,res)}catch(e){next(e)}};
// Device pairing creates no grant. A signed-in user must approve it explicitly.
router.post('/pair/start',wrap((req,res)=>res.json({data:s().pairingStart()})));
router.post('/pair/poll',wrap((req,res)=>res.json({data:s().poll(req.body.deviceCode)})));
router.get('/connect',(req,res)=>res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Connect JARVIS</title><style>body{font:17px system-ui;max-width:650px;margin:4rem auto;padding:1rem}button,input,select{font:inherit;margin:.5rem 0;padding:.6rem}select{width:100%;height:12rem}label{display:block}#result{white-space:pre-wrap}</style><h1>Connect JARVIS</h1><p>JARVIS can read checklist tasks and page status from only the private pages you choose. It writes daily briefings in a new private JARVIS — Today page. Source pages are never edited. Notes, calendars, cloud services and ECC hooks are not connected by this grant.</p><p><a href="/" target="_blank" rel="noopener">Sign in to this workspace first</a>, then reload this page.</p><form id="form"><label>Pairing code <input id="code" required maxlength="12" autocomplete="off"></label><label>Optional private source pages<select id="pages" multiple></select></label><label><input id="capture" type="checkbox"> Allow requested plans to be captured as tasks in the new dashboard</label><p>Connection expires after 90 days. You can revoke it below. Only select information you permit in your briefing.</p><button>Approve connection</button></form><p id="result" role="status"></p><h2>Connections</h2><div id="connections"></div><script>
async function api(path,body,method='POST'){const r=await fetch(path,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const x=await r.json();if(!r.ok)throw Error(x.error||'Request failed');return x.data}
async function load(){try{const p=await api('/api/pages',null,'GET'),me=await api('/api/auth/me',null,'GET');const user=me.user||me;for(const row of p.filter(p=>p.sharing==='private'&&p.owner_id===user.id)){const o=document.createElement('option');o.value=row.id;o.textContent=row.title;pages.append(o)}for(const c of await api('/api/jarvis/connections',null,'GET')){const d=document.createElement('p'),b=document.createElement('button');d.textContent=c.revoked?'Revoked connection':('Connection '+c.id+' ');if(!c.revoked){b.textContent='Revoke';b.onclick=async()=>{await api('/api/jarvis/connections/'+encodeURIComponent(c.id),null,'DELETE');location.reload()};d.append(b);const picker=document.createElement('select');picker.multiple=true;picker.setAttribute('aria-label','Approved source pages');for(const page of p.filter(row=>row.sharing==='private'&&row.owner_id===user.id&&![c.root_id,c.tasks_id].includes(row.id))){const option=document.createElement('option');option.value=page.id;option.textContent=page.title;option.selected=c.source_ids.includes(page.id);picker.append(option)}const save=document.createElement('button');save.textContent='Save selected sources';save.onclick=async()=>{try{await api('/api/jarvis/connections/'+encodeURIComponent(c.id)+'/sources',{sourceIds:[...picker.selectedOptions].map(o=>o.value),consent:true},'PATCH');result.textContent='Source selection saved. JARVIS can now read the selected page tasks and status.'}catch(e){result.textContent=e.message}};const label=document.createElement('p');label.textContent='Choose the private pages whose tasks and status may appear in your JARVIS briefing. No source page will be edited.';d.append(label,picker,save)}connections.append(d)}}catch(e){result.textContent=e.message}}
form.onsubmit=async e=>{e.preventDefault();try{const r=await api('/api/jarvis/pair/approve',{code:code.value,sourceIds:[...pages.selectedOptions].map(o=>o.value),capture:capture.checked,consent:true});result.textContent='Connected. The JARVIS command can now finish pairing.';const a=document.createElement('a');a.href='/pages/'+encodeURIComponent(r.rootId);a.textContent='Open JARVIS — Today';result.append(document.createElement('br'),a)}catch(e){result.textContent=e.message}};load();</script>`));
router.post('/pair/approve',authenticateToken,wrap((req,res)=>res.json({data:s().approve(req.user.id,req.body)})));
router.get('/learning',(req,res)=>res.sendFile(path.join(__dirname, 'nilaLearning.html')));
router.get('/connections',authenticateToken,wrap((req,res)=>res.json({
  data:s().connections(req.user.id).map(connection=>({...connection,learning:nila().mode(connection.id)}))
})));
router.patch('/connections/:id/learning',authenticateToken,wrap((req,res)=>{
  res.json({data:nila().setGrant(req.user.id,req.params.id,req.body)});
}));
router.patch('/connections/:id/sources',authenticateToken,wrap((req,res)=>res.json({data:s().updateSources(req.user.id,req.params.id,req.body)})));
router.delete('/connections/:id',authenticateToken,wrap((req,res)=>{s().revoke(req.user.id,req.params.id);res.json({data:{revoked:true}})}));
router.use((req,res,next)=>{try{const header=req.headers.authorization||'';if(!header.startsWith('Bearer '))throw Object.assign(new Error('Unauthorized'),{status:401});req.jarvis=s().authenticate(header.slice(7));next();}catch(e){next(e)}});
// Integration tokens never enter the general workspace API or grant arbitrary page writes.
router.get('/snapshot',wrap((req,res)=>res.json({data:s().snapshot(req.jarvis)})));
router.post('/tasks',wrap((req,res)=>res.json({data:s().capture(req.jarvis,req.body)})));
router.post('/briefing',wrap((req,res)=>res.json({data:s().briefing(req.jarvis,req.body)})));
router.get('/study',wrap((req,res)=>{
  const course = req.query.course;
  if (course !== undefined && (typeof course !== 'string' || course.length > 200)) {
    throw Object.assign(new Error('Invalid course'), {status:400});
  }
  res.json({data:nila().context(req.jarvis,course)});
}));
router.post('/study/recall',wrap((req,res)=>{
  res.json({data:nila().reserveRecall(req.jarvis,req.body)});
}));
module.exports=router;
