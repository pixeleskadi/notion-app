const { can, properties, readRows, writeCells, fail } = require("./databaseService");
const day=86400000;
const isDateOnly=(value)=>typeof value==="string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const startOf=(value)=> typeof value==="object" && value ? value.start : value;
const endOf=(value)=> typeof value==="object" && value ? value.end || value.start : value;
const move=(value,milliseconds)=>isDateOnly(value) ? new Date(milliseconds).toISOString().slice(0,10) : new Date(milliseconds).toISOString();
function schedule(db,userId,sourceId,{dependencyProperty,dateProperty,endDateProperty,apply=false,preview}){
  can(db,userId,sourceId,"manage");
  const definitions=properties(db,sourceId);
  const relation=definitions.find((p)=>p.id===dependencyProperty && p.type==="relation" && p.config.targetDatabaseId===sourceId);
  const start=definitions.find((p)=>p.id===dateProperty && p.type==="date") || (!dateProperty && definitions.find((p)=>p.type==="date"));
  const end=definitions.find((p)=>p.id===endDateProperty && p.type==="date" && p.id!==start?.id);
  if(!relation || !start || (endDateProperty && !end))fail("Choose a Date property and a predecessor relation pointing to this database");
  const rows=readRows(db,userId,sourceId);
  if(rows.length>2000)fail("Schedule a database with at most 2,000 visible records");
  const byId=new Map(rows.map((row)=>[row.id,row]));
  const seen=new Map(),visiting=new Set(),changes=[];
  function calculate(row){
    if(seen.has(row.id))return seen.get(row.id);
    if(visiting.has(row.id))fail("The predecessor relation contains a dependency cycle",409);
    visiting.add(row.id);
    const raw=row.cells[start.id], rawStart=startOf(raw), rawEnd=end ? startOf(row.cells[end.id]) || rawStart : endOf(raw);
    let from=Date.parse(rawStart),to=Date.parse(rawEnd);
    let floor=-Infinity;
    for(const id of row.cells[relation.id] || []) {
      const predecessor=byId.get(id);
      if(!predecessor)continue;
      const scheduled=calculate(predecessor);
      if(Number.isFinite(scheduled.time))floor=Math.max(floor,scheduled.time+(scheduled.allDay ? day : 0));
    }
    if(Number.isFinite(from) && Number.isFinite(to) && from<floor){
      can(db,userId,row.page_id,"edit");
      if (isDateOnly(rawStart)) floor=Math.ceil(floor/day)*day;
      to= floor+Math.max(0,to-from);
      from=floor;
      const begin=move(rawStart,from),finish=move(rawEnd,to);
      const cells={[start.id]:typeof raw==="object" ? {...raw,start:begin,end:raw.end ? finish : null} : begin};
      if(end){
        const old=row.cells[end.id];
        cells[end.id]=typeof old==="object" && old ? {...old,start:finish,end:null} : finish;
      }
      changes.push({id:row.id,title:row.page_title,start:begin,end:finish,cells});
    }
    visiting.delete(row.id);
    const result={time:to,allDay:isDateOnly(rawEnd)};
    seen.set(row.id,result);
    return result;
  }
  for(const row of rows)calculate(row);
  const key=require("node:crypto").createHash("sha256").update(JSON.stringify(changes)).digest("hex");
  if(apply===true){
    if(key!==preview)fail("Dependencies changed. Preview the schedule again.",409);
    db.transaction(()=>{for(const change of changes)writeCells(db,userId,sourceId,change.id,change.cells)})();
  }
  return {changes:changes.map(({cells,...change})=>change),preview:key};
}
module.exports={schedule};
