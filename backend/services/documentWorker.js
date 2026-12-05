const {pathToFileURL} = require("node:url");
const path = require("node:path");
const { parentPort, workerData } = require("node:worker_threads");
const { sanitizeHtml } = require("../utils/sanitize");
const cap = 2 * 1024 * 1024;

async function convert({format,file}) {
  const buffer=Buffer.from(file);
  if (format==="html") return {sections:[buffer.toString("utf8").slice(0,cap)],warnings:["HTML is imported as sanitized page text. Scripts, layout styling and remote assets are removed."]};
  if (format==="docx") {
    const {readArchive}=require("./importService");
    const files=readArchive(buffer);
    if (!files.has("word/document.xml")) throw new Error("This is not a DOCX document");
    const mammoth=require("mammoth");
    const converted=await mammoth.convertToHtml({buffer},{
      externalFileAccess:false,
      convertImage:mammoth.images.imgElement(()=>Promise.resolve({src:""})),
    });
    return {sections:[converted.value.slice(0,cap)],warnings:["DOCX import preserves supported text formatting. Embedded images and layout are omitted.",...converted.messages.slice(0,10).map((message)=>message.message)]};
  }
  if (buffer.subarray(0,5).toString()!=="%PDF-") throw new Error("This is not a PDF document");
  const {getDocument}=await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task=getDocument({data:new Uint8Array(buffer),isEvalSupported:false,disableFontFace:true,standardFontDataUrl:pathToFileURL(path.join(path.dirname(require.resolve("pdfjs-dist/package.json")),"standard_fonts")+path.sep).href});
  const document=await task.promise;
  const sections=[];
  let length=0;
  try {
    for (let number=1;number<=Math.min(150,document.numPages) && length<cap;number++) {
      const page=await document.getPage(number);
      const content=await page.getTextContent();
      const text=content.items.map((item)=>item.str ?? "").join(" ").slice(0,cap-length);
      length+=text.length;
      if(text.trim()) sections.push(`<p>${sanitizeHtml(text)}</p>`);
      page.cleanup();
    }
    const warnings=["PDF import extracts searchable text. Scanned pages require OCR before import."];
    if (document.numPages>150 || length>=cap) warnings.push("The PDF was truncated at the import limit.");
    return {sections,warnings};
  } finally {await task.destroy();}
}
convert(workerData).then((result)=>parentPort.postMessage(result)).catch((error)=>parentPort.postMessage({error:String(error.message).slice(0,300)}));
