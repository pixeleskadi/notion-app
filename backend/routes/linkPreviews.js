const express=require("express");
const {authenticateToken}=require("../middleware/auth");
const router=express.Router();
const providers=new Map([
  ["www.youtube.com","https://www.youtube.com/oembed"],
  ["youtube.com","https://www.youtube.com/oembed"],
  ["youtu.be","https://www.youtube.com/oembed"],
  ["vimeo.com","https://vimeo.com/api/oembed.json"],
  ["open.spotify.com","https://open.spotify.com/oembed"],
]);
let total=0,windowStart=0;
router.post("/",authenticateToken,async(req,res)=>{
  let link;
  try {link=new URL(req.body?.url)}catch{}
  const endpoint=link && providers.get(link.hostname);
  if(typeof req.body?.url!=="string" || req.body.url.length>1000 || !endpoint || link.protocol!=="https:" || link.username || link.password || link.port)
    return res.status(400).json({error:"Preview is available for YouTube, Vimeo and Spotify links"});
  link.hash="";
  if(Date.now()-windowStart>60000){windowStart=Date.now();total=0;}
  if(++total>40)return res.status(429).json({error:"Too many preview requests. Try again shortly."});
  const url=new URL(endpoint);
  url.searchParams.set("url",link.href);
  url.searchParams.set("format","json");
  try{
    const response=await fetch(url,{signal:AbortSignal.timeout(5000),redirect:"error",headers:{Accept:"application/json"}});
    if(!response.ok || !response.body)throw new Error("Preview unavailable");
    const chunks=[];
    let size=0;
    for await(const chunk of response.body){
      size+=chunk.byteLength;
      if(size>131072)throw new Error("Preview too large");
      chunks.push(Buffer.from(chunk));
    }
    const result=JSON.parse(Buffer.concat(chunks).toString());
    res.json({data:{title:String(result.title || "").slice(0,220),description:[result.author_name,result.provider_name].filter((s)=>typeof s==="string").join(" · ").slice(0,300)}});
  }catch{res.status(502).json({error:"The provider did not return a preview for this link"});}
});
module.exports=router;
