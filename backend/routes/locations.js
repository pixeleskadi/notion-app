const express=require("express");
const {authenticateToken}=require("../middleware/auth");
const router=express.Router();
router.use(authenticateToken);
let nextRequest=0;
const hits=new Map();
function configuredUrl(value) {
  try {
    const url=new URL(value);
    if (url.protocol==="https:" && !url.username && !url.password && url.hostname!=="nominatim.openstreetmap.org" && url.hostname!=="tile.openstreetmap.org") return url;
  } catch {}
  return null;
}
router.get("/config",(req,res)=>{
  const template=process.env.WORKSPACE_MAP_TILES || "";
  const validTiles=["{z}","{x}","{y}"].every((part)=>template.includes(part)) && configuredUrl(template);
  res.json({data:{
    tiles:validTiles ? template : null,
    attribution:String(process.env.WORKSPACE_MAP_ATTRIBUTION || "").slice(0,300),
    geocoder:!!configuredUrl(process.env.WORKSPACE_GEOCODER_URL),
  }});
});
router.post("/lookup",async(req,res)=>{
  const endpoint=configuredUrl(process.env.WORKSPACE_GEOCODER_URL);
  if (!endpoint) return res.status(503).json({error:"Configure a private or contracted geocoder to look up places"});
  const query=typeof req.body?.query==="string" ? req.body.query.trim() : "";
  if (query.length<3 || query.length>250) return res.status(400).json({error:"Enter a place name with 3–250 characters"});
  const key=query.toLowerCase();
  const cached=hits.get(key);
  if(cached && cached.expires>Date.now())return res.json({data:cached.results});
  if (nextRequest>Date.now()) return res.status(429).json({error:"Wait a moment before another place lookup"});
  nextRequest=Date.now()+1100;
  endpoint.searchParams.set("q",query);
  endpoint.searchParams.set("format","jsonv2");
  endpoint.searchParams.set("limit","5");
  try {
    const response=await fetch(endpoint,{redirect:"error",signal:AbortSignal.timeout(5000),headers:{"Accept":"application/json","User-Agent":"PersonalWorkspace/1.0"}});
    if(!response.ok || !response.body)throw new Error("Provider unavailable");
    const chunks=[];
    let bytes=0;
    for await(const chunk of response.body) {
      bytes+=chunk.byteLength;
      if(bytes>262144)throw new Error("Provider response too large");
      chunks.push(Buffer.from(chunk));
    }
    const payload=JSON.parse(Buffer.concat(chunks).toString());
    if(!Array.isArray(payload))throw new Error("Invalid results");
    const results=payload.slice(0,5).flatMap((item)=>{
      if(typeof item.display_name!=="string" || item.lat==null || item.lon==null) return [];
      const lat=Number(item.lat),lon=Number(item.lon);
      return Math.abs(lat)<=90 && Math.abs(lon)<=180 ? [{label:item.display_name.slice(0,250),lat,lon}] : [];
    });
    while(hits.size>=200)hits.delete(hits.keys().next().value);
    hits.set(key,{results,expires:Date.now()+3600000});
    res.json({data:results});
  } catch { res.status(502).json({error:"The configured place provider could not complete your search"}); }
});
module.exports=router;
