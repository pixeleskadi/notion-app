const express=require("express");
const {getDb}=require("../db/connection");
const {authenticateToken}=require("../middleware/auth");
const {modelConfig,sources,askLocal}=require("../services/localAnswers");
const router=express.Router(),running=new Set();
router.use(authenticateToken);
router.get("/sources",(req,res)=>res.json({data:{
  sources:sources(getDb(),req.user.id,String(req.query.q || "").slice(0,300)),
  configured:!!modelConfig(),
}}));
router.post("/answer",async(req,res)=>{
  const {query,question,selected}=req.body ?? {};
  if(typeof query!=="string" || !query.trim() || query.length>300 || typeof question!=="string" || !question.trim() || question.length>2000 ||
    !Array.isArray(selected) || !selected.length || selected.length>8 || selected.some((key)=>typeof key!=="string" || key.length>200))
    return res.status(400).json({error:"Enter a question and select excerpts"});
  const config=modelConfig();
  if(!config)return res.status(503).json({error:"Configure a local Ollama model to enable answers"});
  const excerpts=sources(getDb(),req.user.id,query).filter((item)=>selected.includes(item.key));
  if(excerpts.length!==new Set(selected).size)return res.status(409).json({error:"Selected excerpts changed. Run the source search again."});
  if(running.has(req.user.id))return res.status(429).json({error:"A local answer is already running"});
  running.add(req.user.id);
  try{res.json({data:{answer:await askLocal(config,question,excerpts),sources:excerpts}});}
  catch{res.status(502).json({error:"Local model unavailable. Check the Ollama service and model name."});}
  finally{running.delete(req.user.id);}
});
module.exports=router;
