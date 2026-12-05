const express = require("express");
const {getDb} = require("../db/connection");
const {authenticateToken} = require("../middleware/auth");
const {getAccess,requirePageAccess} = require("../middleware/access");
const router=express.Router();
const active = new Map();
const expiry=16000;

router.post("/:id/presence",authenticateToken,requirePageAccess("read"),(req,res)=>{
  const {clientId,blockId=null,offset=null}=req.body ?? {};
  if(typeof clientId!=="string" || !/^[0-9a-f-]{36}$/i.test(clientId) ||
    (blockId!==null && (typeof blockId!=="string" || blockId.length>200)) ||
    (offset!==null && (!Number.isSafeInteger(offset) || offset<0 || offset>200000)))
    return res.status(400).json({error:"Invalid presence update"});
  const now=Date.now(),db=getDb();
  for(const [key,value] of active)if(now-value.seen>expiry)active.delete(key);
  const pageId=req.params.id;
  const key=JSON.stringify([req.user.id,clientId,pageId]);
  const existing=active.get(key);
  if (!existing && active.size>=500) return res.status(429).json({error:"Presence is busy"});
  if (!existing || now-existing.seen>250) {
    const validBlock = blockId && db.prepare("SELECT 1 FROM blocks WHERE id=? AND page_id=?").get(blockId,pageId);
    active.set(key,{userId:req.user.id,username:req.user.username,clientId,pageId,blockId:validBlock ? blockId : null,offset:validBlock?offset:null,seen:now});
  }
  res.json({data:{
    revision:req.page.revision,
    participants:[...active.entries()].filter(([other,value])=>other!==key && value.pageId===pageId && getAccess(db,value.userId,pageId).canRead)
      .map(([,value])=>({clientId:value.clientId,username:value.username,blockId:value.blockId,offset:value.offset})),
  }});
});
module.exports=router;
