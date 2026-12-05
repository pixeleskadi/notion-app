export function resolveEmbed(value){
  let url;
  try{url=new URL(value)}catch{return null;}
  if(!["https:","http:"].includes(url.protocol) || url.username || url.password)return null;
  const host=url.hostname.replace(/^www\./,"");
  if (host==="youtu.be" || host==="youtube.com" || host==="youtube-nocookie.com"){
    const id=host==="youtu.be" ? url.pathname.split("/")[1] :
      url.searchParams.get("v") || url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1];
    if (/^[\w-]{11}$/.test(id || ""))return {title:"YouTube video",url:"https://www.youtube-nocookie.com/embed/"+id};
  }
  if (host==="vimeo.com" || host==="player.vimeo.com"){
    const id=url.pathname.match(/(?:\/video)?\/(\d+)(?:\/|$)/)?.[1];
    if(id)return {title:"Vimeo video",url:"https://player.vimeo.com/video/"+id};
  }
  if(host==="open.spotify.com"){
    const match=url.pathname.match(/^\/(?:embed\/)?(track|album|playlist|episode|show|artist)\/([a-zA-Z0-9]+)\/?$/);
    if(match)return {title:"Spotify player",url:`https://open.spotify.com/embed/${match[1]}/${match[2]}`};
  }
  if(host==="loom.com"){
    const id=url.pathname.match(/^\/(?:share|embed)\/([a-z0-9]+)\/?$/i)?.[1];
    if(id)return {title:"Loom video",url:"https://www.loom.com/embed/"+id};
  }
  return {title:"Embedded site",url:url.href};
}
