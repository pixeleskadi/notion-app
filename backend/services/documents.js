const path = require("node:path");
const { Worker } = require("node:worker_threads");
const { randomUUID } = require("node:crypto");
const { sanitizeRichHtml, sanitizeHtml, blockText } = require("../utils/sanitize");

const formats = new Set(["html", "docx", "pdf"]);
const documentLimit = 12 * 1024 * 1024;
function extract(buffer, format) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(path.join(__dirname,"documentWorker.js"),{
      workerData:{file:buffer,format},resourceLimits:{maxOldGenerationSizeMb:192},
    });
    const timeout=setTimeout(()=>{
      worker.terminate();
      reject(Object.assign(new Error("Document conversion exceeded its time limit"),{status:422}));
    },15000);
    worker.once("message",(message)=>{
      if (message.error) reject(Object.assign(new Error(message.error),{status:422}));
      else resolve(message);
      worker.terminate();
    });
    worker.once("error",reject);
    worker.once("exit",(code)=>{
      clearTimeout(timeout);
      if(code!==0) reject(Object.assign(new Error("Document conversion stopped"),{status:422}));
    });
  });
}
async function importDocument(db,userId,file) {
  const format = path.extname(file.originalname).slice(1).toLowerCase();
  if (!formats.has(format)) throw Object.assign(new Error("Upload HTML, DOCX, PDF or a workspace ZIP"),{status:400});
  if (file.size > documentLimit) throw Object.assign(new Error("Document exceeds the 12 MB import limit"),{status:413});
  const converted=await extract(file.buffer,format);
  const title=path.basename(file.originalname,path.extname(file.originalname)).trim().slice(0,300) || "Imported document";
  const id=randomUUID();
  const blocks=converted.sections.map((part)=>sanitizeRichHtml(part)).filter((value)=>blockText(value).trim()).slice(0,1000);
  if (!blocks.length) throw Object.assign(new Error("This document has no extractable text"),{status:422});
  db.transaction(()=>{
    db.prepare("INSERT INTO pages(id,title,type,owner_id,sharing) VALUES (?,?,'page',?,'private')").run(id,title,userId);
    const insert=db.prepare("INSERT INTO blocks(id,page_id,type,content,position) VALUES (?,?,'text',?,?)");
    blocks.forEach((content,index)=>insert.run(randomUUID(),id,JSON.stringify(content),index));
  })();
  return {pages:1,databases:0,blocks:blocks.length,pageId:id,warnings:converted.warnings};
}

function outputParts(db,page,userId) {
  const blocks=db.prepare("SELECT type,content FROM blocks WHERE page_id=? ORDER BY position,id").all(page.id);
  const parts=[];
  for (const block of blocks) {
    let content;
    try{content=JSON.parse(block.content)}catch{content=block.content}
    const text=blockText(content);
    const rich=typeof content==="string" ? content : content?.text;
    if (text) parts.push({text,html:typeof rich==="string" && rich ? sanitizeRichHtml(rich) : sanitizeHtml(text),type:block.type});
  }
  if (page.type==="database") {
    const service=require("./databaseService");
    const definitions=service.properties(db,page.id);
    for (const row of service.readRows(db,userId,page.id)) {
      const values=definitions.filter((prop)=>!prop.is_title).map((prop)=>{
        const cell=row.cells[prop.id];
        const display=typeof cell==="object" ? cell?.formulaText ?? JSON.stringify(cell) : String(cell ?? "");
        return display && display!=="null" ? `${prop.name}: ${display}` : null;
      }).filter(Boolean);
      const text=[row.page_title,...values].join(" · ");
      parts.push({text,html:sanitizeHtml(text),type:"text"});
    }
  }
  return parts;
}

async function exportDocument(db,page,userId,format) {
  const parts=outputParts(db,page,userId);
  if (format==="html") {
    const content=parts.map((part)=>`<section>${part.html}</section>`).join("\n");
    return {mime:"text/html",bytes:Buffer.from(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${sanitizeHtml(page.title)}</title><h1>${sanitizeHtml(page.title)}</h1>${content}</html>`)};
  }
  if (format==="docx") {
    const {Document,Paragraph,Packer,HeadingLevel}=require("docx");
    const doc=new Document({sections:[{children:[
      new Paragraph({text:page.title,heading:HeadingLevel.TITLE}),
      ...parts.map(({text,type})=>new Paragraph({text,...(/^heading[1-3]$/.test(type) ? {heading:HeadingLevel["HEADING_"+type.at(-1)]} : {})})),
    ]}]});
    return {mime:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",bytes:await Packer.toBuffer(doc)};
  }
  if (format==="pdf") {
    const PDFDocument=require("pdfkit");
    const doc=new PDFDocument({margin:52,info:{Title:page.title}});
    if (process.env.WORKSPACE_PDF_FONT) doc.font(process.env.WORKSPACE_PDF_FONT);
    const finished=new Promise((resolve,reject)=>{
      const chunks=[];doc.on("data",(chunk)=>chunks.push(chunk));doc.on("error",reject);doc.on("end",()=>resolve(Buffer.concat(chunks)));
    });
    doc.fontSize(24).text(page.title).moveDown();
    for (const {text,type} of parts) doc.fontSize(/^heading/.test(type) ? 17 : 11).text(text).moveDown(.6);
    doc.end();
    return {mime:"application/pdf",bytes:await finished};
  }
  throw Object.assign(new Error("Unsupported document format"),{status:400});
}
module.exports={importDocument,exportDocument,formats};
