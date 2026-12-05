import React,{useEffect,useRef,useState} from "react";
import api from "../../utils/api";

function selectionFor(container){
  const selection=window.getSelection();
  if(!selection?.focusNode)return {};
  const element=selection.focusNode.parentElement?.closest("[data-comment-block]");
  if(!element || !container?.contains(element))return {};
  try {
    const range=document.createRange();
    range.selectNodeContents(element);range.setEnd(selection.focusNode,selection.focusOffset);
    return {blockId:element.dataset.commentBlock,offset:range.toString().length};
  } catch { return {}; }
}

export default function PagePresence({pageId,root,onRemoteChange}) {
  const tab=useRef(null);
  if (!tab.current) tab.current=crypto.randomUUID();
  const notify=useRef(onRemoteChange);
  notify.current=onRemoteChange;
  const [participants,setParticipants]=useState([]);
  const [carets,setCarets]=useState([]);
  useEffect(()=>{
    const controller=new AbortController();
    let lastRevision;
    let running=false;
    const ping=async()=>{
      if(document.hidden || !navigator.onLine || running)return;
      running=true;
      try {
        const {data}=await api.post(`/pages/${pageId}/presence`,{clientId:tab.current,...selectionFor(root.current)},{signal:controller.signal});
        if(controller.signal.aborted)return;
        setParticipants(data.data.participants);
        if(data.data.revision!==lastRevision)notify.current?.(data.data.revision);
        lastRevision=data.data.revision;
      } catch {}
      finally {running=false;}
    };
    const interval=setInterval(ping,3000);ping();
    return ()=>{clearInterval(interval);controller.abort()};
  },[pageId,root]);
  useEffect(()=>{
    const position=()=>{
      const points=[];
      for(const participant of participants){
        const block=participant.blockId && document.getElementById("block-"+participant.blockId);
        if(!block || !root.current?.contains(block) || participant.offset===null) continue;
        const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
        let node,offset=participant.offset;
        while((node=walker.nextNode())){
          if(offset>node.length){offset-=node.length;continue;}
          const range=document.createRange();range.setStart(node,offset);range.collapse(true);
          const rect=range.getBoundingClientRect();
          if(rect.height>0 && rect.top>=0 && rect.top<window.innerHeight)points.push({...participant,left:rect.left,top:rect.top,height:rect.height});
          break;
        }
      }
      setCarets(points);
    };
    position();
    window.addEventListener("resize",position);document.addEventListener("scroll",position,true);
    return ()=>{window.removeEventListener("resize",position);document.removeEventListener("scroll",position,true)};
  },[participants,root]);
  if (!participants.length)return null;
  return <>
    <p className="text-xs text-gray-500 mt-1" role="status">{participants.map((p)=>p.username).join(", ")} viewing this page</p>
    {carets.map((caret)=><span key={caret.clientId} aria-hidden="true" className="fixed pointer-events-none z-10 w-0.5 bg-violet-500" style={{left:caret.left,top:caret.top,height:caret.height}}>
      <span className="absolute top-0 whitespace-nowrap -translate-y-full text-[10px] rounded bg-violet-700 text-white px-1">{caret.username}</span>
    </span>)}
  </>;
}
