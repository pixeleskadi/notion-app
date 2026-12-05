import React,{useMemo,useState} from "react";

function project(lat,lon,zoom){
  const span=256*2**zoom;
  const angle=Math.min(85.05,Math.max(-85.05,Number(lat)))*Math.PI/180;
  return [(Number(lon)+180)/360*span,(1-Math.asinh(Math.tan(angle))/Math.PI)/2*span];
}
export default function ProviderMap({config,places,onOpen}){
  const [zoom,setZoom]=useState(3);
  const [center,setCenter]=useState(()=>project(places[0]?.lat || 0,places[0]?.lon || 0,3));
  const tiles=useMemo(()=>{
    const firstX=Math.floor((center[0]-350)/256),firstY=Math.floor((center[1]-210)/256);
    const result=[];
    for(let y=firstY;y<=Math.floor((center[1]+210)/256);y++)
      for(let x=firstX;x<=Math.floor((center[0]+350)/256);x++){
        const span=2**zoom;
        if(y<0 || y>=span)continue;
        const url=config.tiles.replaceAll("{z}",zoom).replaceAll("{x}",(x%span+span)%span).replaceAll("{y}",y);
        result.push({key:x+":"+y,url,left:x*256-center[0]+350,top:y*256-center[1]+210});
      }
    return result;
  },[center,zoom,config.tiles]);
  function changeZoom(delta){
    const level=Math.max(1,Math.min(16,zoom+delta));
    setCenter(([x,y])=>[x*2**(level-zoom),y*2**(level-zoom)]);setZoom(level);
  }
  function move(x,y){setCenter(([a,b])=>[a+x,Math.max(0,Math.min(256*2**zoom,b+y))]);}
  return <section aria-label="Provider map" className="mb-4">
    <div className="db-toolbar">
      <button className="db-button" aria-label="Zoom in" onClick={()=>changeZoom(1)}>+</button>
      <button className="db-button" aria-label="Zoom out" onClick={()=>changeZoom(-1)}>−</button>
      {[["West",-160,0],["North",0,-160],["South",0,160],["East",160,0]].map(([label,x,y])=><button className="db-button" key={label} onClick={()=>move(x,y)}>{label}</button>)}
      <select aria-label="Center map on place" value="" onChange={(event)=>{
        const place=places.find((item)=>item.id===event.target.value);
        if(place)setCenter(project(place.lat,place.lon,zoom));
      }}><option value="">Center on a place</option>{places.map((place)=><option key={place.id} value={place.id}>{place.title}</option>)}</select>
    </div>
    <div className="overflow-x-auto">
      <div className="relative overflow-hidden bg-slate-100 rounded" style={{width:700,height:420}}>
        {tiles.map((tile)=><img key={tile.key} alt="" src={tile.url} referrerPolicy="no-referrer" className="absolute max-w-none" width={256} height={256} style={{left:tile.left,top:tile.top}}/>)}
        {places.map((place)=>{
          const x=project(place.lat,place.lon,zoom);
          x[0]+=Math.round((center[0]-x[0])/(256*2**zoom))*256*2**zoom;
          const left=x[0]-center[0]+350,top=x[1]-center[1]+210;
          return left>=0 && left<=700 && top>=0 && top<=420 ? <button className="absolute bg-blue-700 text-white rounded-full -translate-x-1/2 -translate-y-1/2 h-7 w-7" title={place.title} aria-label={place.title} key={place.id} style={{left,top}} onClick={()=>onOpen(place.row)}>•</button> : null;
        })}
      </div>
    </div>
    <p className="db-muted mt-1">{config.attribution}</p>
  </section>;
}
