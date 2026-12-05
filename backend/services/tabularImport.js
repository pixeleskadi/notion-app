const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const Database=require("better-sqlite3");
const AdmZip=require("adm-zip");
const {importArchive,parseCSV}=require("./importService");

const limit=2000;
const error=(message)=>Object.assign(new Error(message),{status:400});
function inspectSQLite(buffer,table) {
  if(buffer.subarray(0,16).toString()!=="SQLite format 3\0")throw error("Upload a valid SQLite snapshot");
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),"workspace-sqlite-"));
  const file=path.join(directory,"input.sqlite");
  let database;
  try{
    fs.writeFileSync(file,buffer,{mode:0o600,flag:"wx"});
    database=new Database(file,{readonly:true,fileMustExist:true});
    database.pragma("trusted_schema=OFF");
    database.pragma("query_only=ON");
    const available=database.prepare("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 100").all().map((entry)=>entry.name);
    if(table===undefined)return available;
    if(!available.includes(table))throw error("Choose a regular table from the snapshot");
    const identifier='"'+table.replaceAll('"','""')+'"';
    const columns=database.prepare("SELECT name,type FROM pragma_table_info(?) ORDER BY cid").all(table);
    if(!columns.length || columns.length>100)throw error("A table must have 1–100 columns");
    const fields=columns.map((column)=>'"'+column.name.replaceAll('"','""')+'"').join(",");
    const rows=database.prepare("SELECT "+fields+" FROM "+identifier+" LIMIT ?").raw(true).all(limit+1);
    return {columns,rows,truncated:rows.length>limit};
  }finally{database?.close();fs.rmSync(directory,{recursive:true,force:true});}
}
function importTabular(db,userId,file,dataDir,table) {
  if(file.size>16*1024*1024)throw error("Tabular snapshots must be under 16 MB");
  const extension=path.extname(file.originalname).toLowerCase();
  let data;
  if(extension===".csv"){
    const csv=parseCSV(file.buffer.toString("utf8").replace(/^\uFEFF/,""));
    data={columns:csv.headers.map((name)=>({name,type:"TEXT"})),rows:csv.values,truncated:csv.values.length>limit};
  } else data=inspectSQLite(file.buffer,table??"");
  if(!data.columns.length || data.columns.length>100)throw error("The input must have 1–100 columns");
  const firstText=data.columns.findIndex((column)=>!/(INT|REAL|DOUBLE|FLOAT|NUM|DECIMAL)/i.test(column.type));
  const root=randomUUID();
  const title=String(table || path.basename(file.originalname,extension)).slice(0,200);
  const pages=[{id:root,title,type:"database"}],properties=[],rows=[];
  const mapping=data.columns.map(({name,type},index)=>({
    id:randomUUID(),database_id:root,name:name.slice(0,200),
    type:index===firstText ? "title" : /INT|REAL|DOUBLE|FLOAT|NUM|DECIMAL/i.test(type) ? "number" : "text",
    is_title:index===firstText ? 1 : 0,position:index+1,config:{},
  }));
  const titleProperty=mapping.find((prop)=>prop.is_title) || {id:randomUUID(),database_id:root,name:"Record",type:"title",is_title:1,position:0,config:{}};
  if(firstText<0)properties.push(titleProperty);
  properties.push(...mapping);
  let omittedBlobs=0;
  data.rows.slice(0,limit).forEach((record,index)=>{
    const pageId=randomUUID(),cells={};
    for(const [i,prop] of mapping.entries()){
      const value=record[i];
      if(value===undefined || value===null)continue;
      if(Buffer.isBuffer(value)){omittedBlobs++;continue;}
      if(prop.type==="number" && !Number.isFinite(Number(value)))continue;
      cells[prop.id]=prop.type==="number" ? Number(value) : String(value).slice(0,16000);
    }
    const recordTitle=String(cells[titleProperty.id] || `Record ${index+1}`).slice(0,1000);
    cells[titleProperty.id]=recordTitle;
    pages.push({id:pageId,title:recordTitle,type:"page",parent_id:root});
    rows.push({id:randomUUID(),database_id:root,page_id:pageId,cells,position:index});
  });
  const archive=new AdmZip();
  archive.addFile("workspace.json",Buffer.from(JSON.stringify({format:"personal-workspace-v1",pages,properties,rows,blocks:[]})));
  const result=importArchive(db,userId,archive.toBuffer(),dataDir,{rootId:root});
  if(data.truncated)result.warnings.push(`Imported the first ${limit} rows.`);
  if(omittedBlobs)result.warnings.push(`Skipped ${omittedBlobs} binary values.`);
  result.warnings.push("This import is a private snapshot. Source changes require another import.");
  return result;
}
module.exports={inspectSQLite,importTabular};
