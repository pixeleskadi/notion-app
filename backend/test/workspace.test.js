const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "workspace-regression-"));
process.env.NOTION_DATA_DIR = dir;
process.env.JWT_SECRET = "synthetic-test-secret-at-least-32-characters";
process.env.GITHUB_BACKUP_ENABLED = "false";
const { getDb, closeDb } = require("../db/connection");
const jwt = require("jsonwebtoken");
let db, server, origin;
const tokens = {};
async function request(method, url, body, user = "a", extra = {}) {
  const r = await fetch(origin + url, {
    method,
    headers: {
      ...(user ? { authorization: "Bearer " + tokens[user] } : {}),
      "content-type": "application/json",
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: r.status,
    cookie: r.headers.get("set-cookie"),
    data: r.headers.get("content-type")?.includes("json")
      ? await r.json()
      : await r.text(),
  };
}
const page = async (title, parent_id) =>
  (await request("POST", "/api/pages", { title, parent_id })).data.data;
before(async () => {
  db = getDb();
  for (const id of ["a", "b"]) {
    db.prepare(
      "INSERT INTO users(id,username,password_hash) VALUES(?,?,?)",
    ).run(id, id, "unused");
    tokens[id] = jwt.sign({ id, username: id }, process.env.JWT_SECRET);
  }
  server = require("../server").createApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});
test("private page boundaries cover content, search, history, comments and AI", async () => {
  const p = await page("Secret fixture");
  await request("POST", `/api/pages/${p.id}/blocks`, {
    type: "text",
    content: "<p>NeedlePrivate</p>",
  });
  for (const url of [
    `/api/pages/${p.id}`,
    `/api/pages/${p.id}/blocks`,
    `/api/pages/${p.id}/comments`,
    `/api/versions/${p.id}`,
  ])
    assert.equal((await request("GET", url, undefined, "b")).status, 404, url);
  assert.equal(
    (
      await request(
        "POST",
        `/api/pages/${p.id}/comments`,
        { content: "intruder" },
        "b",
      )
    ).status,
    404,
  );
  assert.equal(
    (await request("GET", `/api/public/pages/${p.id}`, undefined, null)).status,
    404,
  );
  const result = await request(
    "GET",
    "/api/search?q=NeedlePrivate",
    undefined,
    "b",
  );
  assert.equal(JSON.stringify(result.data).includes("NeedlePrivate"), false);
});
test("inherited view grants do not authorize edits; lock and trash apply across routes", async () => {
  const parent = await page("Parent"),
    child = await page("Child", parent.id);
  db.prepare(
    "INSERT INTO page_permissions(id,page_id,user_id,level) VALUES(?,?,?,?)",
  ).run("view-grant", parent.id, "b", "view");
  assert.equal(
    (await request("GET", `/api/pages/${child.id}`, undefined, "b")).status,
    200,
  );
  assert.equal(
    (
      await request(
        "POST",
        `/api/pages/${child.id}/blocks`,
        { type: "text", content: "No" },
        "b",
      )
    ).status,
    403,
  );
  await request("PATCH", `/api/pages/${child.id}`, { locked: true });
  assert.equal(
    (await request("POST", `/api/pages/${child.id}/blocks`, { type: "text" }))
      .status,
    403,
  );
  await request("PATCH", `/api/pages/${child.id}`, { locked: false });
  assert.equal(
    (await request("DELETE", `/api/pages/${parent.id}`)).status,
    204,
  );
  assert.equal((await request("GET", `/api/pages/${child.id}`)).status, 404);
  assert.equal(
    (await request("POST", `/api/pages/${child.id}/restore`, {})).status,
    400,
  );
  await request("POST", `/api/pages/${parent.id}/restore`, {});
  assert.equal((await request("GET", `/api/pages/${child.id}`)).status, 200);
});
test("batch revisions reject stale writes and malformed snapshots atomically", async () => {
  const p = await page("Revision fixture");
  const blocks = [
    {
      id: "stable-block",
      type: "text",
      content: '<script>alert(1)</script><p onclick="x()">Safe</p>',
    },
  ];
  const first = await request("PUT", `/api/pages/${p.id}/blocks/batch`, {
    blocks,
    revision: p.revision,
  });
  assert.equal(first.status, 200);
  assert.equal(first.data.data[0].id, "stable-block");
  assert.equal(first.data.data[0].content.includes("script"), false);
  assert.equal(first.data.data[0].content.includes("onclick"), false);
  assert.equal(
    (
      await request("PUT", `/api/pages/${p.id}/blocks/batch`, {
        blocks: [],
        revision: p.revision,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await request("PUT", `/api/pages/${p.id}/blocks/batch`, {
        blocks: [{ id: "cycle", type: "text", parent_block_id: "cycle" }],
      })
    ).status,
    400,
  );
  assert.equal(
    (await request("GET", `/api/pages/${p.id}/blocks`)).data.data.length,
    1,
  );
});
test("table and nested content search, backlinks and inherited public reading", async () => {
  const target = await page("Target"),
    source = await page("Source");
  await request("PUT", `/api/pages/${source.id}/blocks/batch`, {
    blocks: [
      {
        id: "link-block",
        type: "text",
        content: `<page-link pageid="${target.id}" title="Target">Target</page-link>`,
      },
      {
        id: "table-block",
        type: "table",
        content: { rows: [["NestedNeedle"]] },
      },
    ],
  });
  const result = await request("GET", "/api/search?q=NestedNeedle");
  assert.equal(JSON.stringify(result.data).includes(source.id), true);
  const links = await request("GET", `/api/pages/${target.id}/backlinks`);
  assert.equal(links.data.data[0].id, source.id);
  await request("PATCH", `/api/pages/${source.id}`, { sharing: "public" });
  const child = await page("Public child", source.id);
  assert.equal(
    (await request("GET", `/api/public/pages/${child.id}`, undefined, null))
      .status,
    200,
  );
  await request("PATCH", `/api/pages/${child.id}`, {
    inherit_permissions: false,
  });
  assert.equal(
    (await request("GET", `/api/public/pages/${child.id}`, undefined, null))
      .status,
    404,
  );
});
test("cookie mutations reject foreign origins and revoked sessions fail", async () => {
  assert.equal(
    (
      await request("POST", "/api/pages", { title: "CSRF" }, null, {
        cookie: "notion_session=" + tokens.a,
        origin: "https://foreign.example",
      })
    ).status,
    403,
  );
  db.prepare("UPDATE users SET auth_version=auth_version+1 WHERE id=?").run(
    "b",
  );
  assert.equal(
    (await request("GET", "/api/pages", undefined, "b")).status,
    401,
  );
});
test("query and visit do not emit refresh events; actual mutations do", async () => {
  const controller = new AbortController();
  const stream = await fetch(origin + "/api/events", {
    headers: { authorization: "Bearer " + tokens.a },
    signal: controller.signal,
  });
  const reader = stream.body.getReader();
  const pending = reader.read();
  try {
    const p = await page("SSE source");
    // Consume the actual creation notification before testing read-like POSTs.
    await pending;
    const next = reader.read();
    await request("POST", `/api/databases/${p.id}/query`, {});
    await request("POST", "/api/sidebar/visit", { page_id: p.id });
    const quiet = await Promise.race([
      next.then(() => false),
      new Promise((resolve) => setTimeout(() => resolve(true), 100)),
    ]);
    assert.equal(
      quiet,
      true,
      "read/telemetry calls must not broadcast refresh",
    );
    await request("PATCH", `/api/pages/${p.id}`, { title: "SSE changed" });
    const event = await next;
    assert.match(new TextDecoder().decode(event.value), /refresh/);
  } finally {
    controller.abort();
    await reader.cancel().catch(() => {});
  }
});
test("history restore preserves block identities and reply threads support resolution", async () => {
  const p = await page("History fixture");
  await request("PUT", `/api/pages/${p.id}/blocks/batch`, {
    blocks: [{ id: "history-anchor", type: "text", content: "Original" }],
  });
  await request("PATCH", `/api/pages/${p.id}/blocks/history-anchor`, {
    content: "Changed",
  });
  const versionId = db
    .prepare(
      "SELECT id FROM page_versions WHERE page_id=? AND snapshot LIKE ? ORDER BY created_at DESC LIMIT 1",
    )
    .get(p.id, "%Original%").id;
  assert.equal(
    (await request("POST", `/api/versions/${p.id}/${versionId}/restore`, {}))
      .status,
    200,
  );
  const restored = (await request("GET", `/api/pages/${p.id}/blocks`)).data
    .data;
  assert.equal(restored[0].id, "history-anchor");
  assert.equal(restored[0].content, "Original");
  const comment = (
    await request("POST", `/api/pages/${p.id}/comments`, {
      content: "Thread",
      block_id: "history-anchor",
    })
  ).data.data;
  const reply = await request("POST", `/api/pages/${p.id}/comments`, {
    content: "Reply",
    parent_id: comment.id,
  });
  assert.equal(reply.data.data.parent_id, comment.id);
  const resolved = await request(
    "PATCH",
    `/api/pages/${p.id}/comments/${comment.id}`,
    { resolved: true, reaction: "👍" },
  );
  assert.ok(resolved.data.data.resolved_at);
  assert.deepEqual(resolved.data.data.reactions["👍"], ["a"]);
});

test("full-text search indexes edits and graph sends only readable links", async () => {
  tokens.b=jwt.sign({id:"b",username:"b",version:db.prepare("SELECT auth_version FROM users WHERE id=?").get("b").auth_version},process.env.JWT_SECRET);
  const root=await page("Graph project"), child=await page("Graph task",root.id);
  const b=(await request("POST",`/api/pages/${child.id}/blocks`,{
    type:"text",content:`<p>Redwood planning</p><page-link pageid="${root.id}" title="Graph project">Graph project</page-link>`,
  })).data.data;
  const search=async(query)=> (await request("GET","/api/search?"+query)).data.data;
  assert.equal((await search("q=redwood+planning&phrase=true")).blocks[0].pageId,child.id);
  assert.equal((await search("q=redwood&titleOnly=true")).blocks.length,0);
  await request("PATCH",`/api/pages/${child.id}/blocks/${b.id}`,{content:"<p>Oak backlog</p>"});
  assert.equal((await search("q=redwood")).blocks.length,0);
  assert.equal((await search("q=oak")).blocks[0].pageId,child.id);
  const graph=(await request("GET","/api/graph")).data.data;
  assert.ok(graph.edges.some((edge)=>edge.from===root.id && edge.to===child.id && edge.kind==="contains"));
  const restricted=(await request("GET","/api/graph",undefined,"b")).data.data;
  assert.ok(!restricted.nodes.some((node)=>node.id===root.id || node.id===child.id));
});
test("duplicate copies a readable subtree and remaps internal mentions",async()=>{
  const root=await page("Copy project"), child=await page("Child notes",root.id);
  await request("POST",`/api/pages/${root.id}/blocks`,{type:"text",content:`<page-link pageid="${child.id}" title="Child notes">Child notes</page-link>`});
  const result=await request("POST",`/api/pages/${root.id}/duplicate`,{});
  assert.equal(result.status,201, JSON.stringify(result.data));
  const copy=result.data.data;
  const newChild=db.prepare("SELECT id FROM pages WHERE parent_id=?").get(copy.id);
  assert.notEqual(newChild.id,child.id);
  assert.equal(copy.sharing,"private");
  const copyBody=await request("GET",`/api/pages/${copy.id}/blocks`);
  assert.match(JSON.stringify(copyBody.data),new RegExp(newChild.id));
  assert.doesNotMatch(JSON.stringify(copyBody.data),new RegExp(child.id));
});
test("anonymous forms are write-only, private, and revocable", async () => {
  const source=(await request("POST","/api/pages",{title:"Private responses",type:"database"})).data.data;
  const field=(await request("GET",`/api/databases/${source.id}/schema`)).data.data[0].id;
  const form=(await request("POST",`/api/databases/${source.id}/forms`,{name:"Contact",questions:[{propertyId:field,required:true}]})).data.data;
  const admin=`/api/databases/${source.id}/forms/${form.id}/link`;
  const token=(await request("PUT",admin)).data.data.token;
  const url=`/api/public/forms/${token}`;
  const result=await request("GET",url,undefined,null);
  assert.equal(result.data.data.name,"Contact");
  assert.ok(!JSON.stringify(result.data).includes(source.id));
  assert.equal((await request("POST",url,{cells:{secret:"unexpected"}},null)).status,400);
  assert.equal((await request("POST",url,{cells:{}},null)).status,400);
  assert.deepEqual((await request("POST",url,{cells:{[field]:"Response"}},null)).data,{data:{submitted:true}});
  const item=db.prepare("SELECT page_id FROM db_rows WHERE database_id=?").get(source.id);
  assert.equal((await request("GET",`/api/public/pages/${item.page_id}`,undefined,null)).status,404);
  await request("DELETE",admin);
  assert.equal((await request("GET",url,undefined,null)).status,404);
});
test("record rules restrict direct pages, search, and ownership overrides",async()=>{
  const source=(await request("POST","/api/pages",{title:"Assigned",type:"database"})).data.data;
  await request("PATCH",`/api/pages/${source.id}`,{sharing:"shared"});
  const endpoint=`/api/databases/${source.id}`;
  const person=(await request("POST",endpoint+"/properties",{name:"Assignee",type:"person"})).data.data;
  const assigned=(await request("POST",endpoint+"/rows",{title:"AssignedBirch",cells:{[person.id]:["b"]}})).data.data;
  const hidden=(await request("POST",endpoint+"/rows",{title:"HiddenBirch"})).data.data;
  const change=await request("PUT",endpoint+"/record-policy",{enabled:true,rules:[{propertyId:person.id,level:"view"}]});
  assert.equal(change.status,200);
  const record=await request("GET",endpoint+"/rows",undefined,"b");
  assert.equal(record.status,200,JSON.stringify(record.data));
  assert.deepEqual(record.data.data.map((r)=>r.id),[assigned.id]);
  assert.equal((await request("GET",`/api/pages/${hidden.page_id}`,undefined,"b")).status,404);
  assert.equal((await request("PATCH",`/api/pages/${assigned.page_id}`,{title:"Forbidden"},"b")).status,403);
  assert.equal((await request("GET","/api/search?q=HiddenBirch",undefined,"b")).data.data.pages.length,0);
  assert.equal((await request("GET",`/api/pages/${hidden.page_id}`)).status,200);
});
test("database cell history restores a changed field and preserves other edits",async()=>{
  const source=(await request("POST","/api/pages",{title:"History",type:"database"})).data.data;
  const endpoint=`/api/databases/${source.id}`;
  const makeNumber=async(name)=>(await request("POST",endpoint+"/properties",{name,type:"number"})).data.data.id;
  const count=await makeNumber("Count"), points=await makeNumber("Points");
  const row=(await request("POST",endpoint+"/rows",{cells:{[count]:1,[points]:2}})).data.data;
  const cells=endpoint+`/rows/${row.id}/cells`;
  assert.equal((await request("PATCH",cells,{[count]:5})).status,200);
  const entries=(await request("GET",endpoint+"/data-history")).data.data;
  const entry=entries.find((e)=>e.current?.cells?.[count]===5 && e.previous?.cells?.[count]===1);
  assert.ok(entry);
  await request("PATCH",cells,{[points]:8});
  assert.equal((await request("POST",endpoint+`/data-history/${entry.id}/restore`,{})).status,200);
  const updated=(await request("GET",endpoint+"/rows")).data.data[0];
  assert.equal(updated.cells[count],1);
  assert.equal(updated.cells[points],8);
});
test("scheduled template jobs and reminders run once; record automations use typed values",async()=>{
  const source=(await request("POST","/api/pages",{title:"Scheduled tasks",type:"database"})).data.data;
  const endpoint=`/api/databases/${source.id}`;
  const count=(await request("POST",endpoint+"/properties",{name:"Count",type:"number"})).data.data.id;
  const check=(await request("POST",endpoint+"/properties",{name:"Done",type:"checkbox"})).data.data.id;
  const template=(await request("POST",endpoint+"/templates",{name:"Daily",title:"Automatic task"})).data.data.id;
  const next=new Date(Date.now()+60000);
  const jobs=`/api/jobs/database/${source.id}`;
  assert.equal((await request("POST",jobs,{name:"Daily",kind:"template",config:{templateId:template,interval:"daily",start:next.toISOString()}})).status,201);
  assert.equal((await request("POST",jobs,{name:"Auto check",kind:"record",config:{triggerProperty:count,equals:3,actionProperty:check,set:true}})).status,201);
  const row=(await request("POST",endpoint+"/rows",{title:"Manual task",cells:{[count]:3}})).data.data;
  assert.equal((await request("POST","/api/jobs/reminders",{content:"Review task",due:next.toISOString(),pageId:row.page_id})).status,201);
  const {runJobs}=require("../services/jobs");
  runJobs(db,next);
  runJobs(db,next);
  const rows=(await request("GET",endpoint+"/rows")).data.data;
  assert.equal(rows.filter((r)=>r.page_title==="Automatic task").length,1);
  assert.equal(rows.find((r)=>r.id===row.id).cells[check],true);
  const inbox=(await request("GET","/api/jobs/inbox")).data.data;
  assert.equal(inbox.notifications.filter((n)=>n.content==="Review task").length,1);
  assert.equal(inbox.reminders.length,0);
});
test("selected text annotations retain their quote and existing block attachment",async()=>{
  const p=await page("Annotated page");
  const block=(await request("POST",`/api/pages/${p.id}/blocks`,{type:"text",content:"Visible quote"})).data.data;
  const comment=await request("POST",`/api/pages/${p.id}/comments`,{block_id:block.id,selected_text:"Visible quote",content:"Check this"});
  assert.equal(comment.status,201);
  assert.equal(comment.data.data.selected_text,"Visible quote");
});
test("page documents export real files and reimport private searchable content",async()=>{
  const p=await page("Personal notes");
  await request("POST",`/api/pages/${p.id}/blocks`,{type:"text",content:"<p>RoundtripCedar</p>"});
  for(const [format,signature] of [["html","<!doctype"],["docx","PK"],["pdf","%PDF-"]]){
    const response=await fetch(`${origin}/api/export/page/${p.id}/${format}`,{headers:{authorization:"Bearer "+tokens.a}});
    assert.equal(response.status,200,await response.clone().text().then((t)=>t.slice(0,120)));
    const bytes=Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0,signature.length).toString(),signature);
    const file=new FormData();
    file.set("file",new Blob([bytes]),`Imported notes.${format}`);
    const uploaded=await fetch(origin+"/api/import",{method:"POST",headers:{authorization:"Bearer "+tokens.a},body:file});
    const result=await uploaded.json();
    assert.equal(uploaded.status,200,JSON.stringify(result));
    const text=await request("GET",`/api/pages/${result.data.pageId}/blocks`);
    assert.match(JSON.stringify(text.data),/RoundtripCedar/);
  }
});

test("two signed-in users edit the same private page through a direct grant", async () => {
  const shared = await page("Shared project");
  const pagePath = `/api/pages/${shared.id}`;
  const blockPath = pagePath + "/blocks";
  assert.equal((await request("GET", pagePath, undefined, "b")).status, 404);
  assert.equal((await request("POST", `/api/permissions/${shared.id}/permissions`, {
    user_id:"b", level:"edit",
  })).status, 200);
  assert.equal((await request("GET", `/api/public/pages/${shared.id}`, undefined, null)).status, 404);
  const original = [{id:"shared-left",type:"text",content:"First"}, {id:"shared-right",type:"text",content:"Second"}];
  await request("PUT", blockPath+"/batch", {blocks:original});
  const start=(await request("GET",blockPath,undefined,"b")).data;
  await request("POST",pagePath+"/presence",{clientId:"b3cd7082-7ae8-4d83-a968-280eb142a810",blockId:"shared-left",offset:1});
  const presence=await request("POST",pagePath+"/presence",{clientId:"f2ca1091-a4ba-4fcc-8441-66f85e2baf04",blockId:"shared-right",offset:2},"b");
  assert.equal(presence.data.data.participants[0].blockId,"shared-left");

  const first = [{ ...original[0], content:"Edited on Mac" }, original[1]];
  assert.equal((await request("PUT",blockPath+"/batch",{blocks:first,revision:start.revision})).status,200);
  const second = [original[0],{...original[1],content:"Edited on Windows"}];
  assert.equal((await request("PUT",blockPath+"/batch",{blocks:second,revision:start.revision},"b")).status,409);
  const latest=(await request("GET",blockPath,undefined,"b")).data;
  const {mergeDocuments}=await import("../../frontend/src/components/blocks/documentSaveQueue.js");
  const merged=mergeDocuments(start.data,second,latest.data);
  assert.equal((await request("PUT",blockPath+"/batch",{blocks:merged,revision:latest.revision},"b")).status,200);
  assert.deepEqual((await request("GET",blockPath)).data.data.map((item)=>item.content),["Edited on Mac","Edited on Windows"]);

  assert.equal((await request("DELETE",`/api/permissions/${shared.id}/permissions/b`)).status,204);
  assert.equal((await request("GET",blockPath,undefined,"b")).status,404);
  const after=await request("POST",pagePath+"/presence",{clientId:"b3cd7082-7ae8-4d83-a968-280eb142a810"});
  assert.deepEqual(after.data.data.participants,[]);
});

test("CSV and SQLite files become private databases without mutating the source", async () => {
  async function upload(endpoint, name, bytes, fields = {}) {
    const form = new FormData();
    form.set("file", new Blob([bytes]), name);
    for (const [key,value] of Object.entries(fields)) form.set(key,value);
    const response = await fetch(origin+endpoint, {method:"POST",headers:{authorization:"Bearer "+tokens.a},body:form});
    const result = await response.json();
    assert.equal(response.status,200,JSON.stringify(result));
    return result.data;
  }
  const csv = await upload("/api/import", "Plan.csv", Buffer.from('Task,Details\n"Friday dinner","Make a reservation"'));
  const first = await request("GET",`/api/databases/${csv.rootId}/rows`);
  assert.deepEqual(first.data.data.map((r)=>r.page_title),["Friday dinner"]);

  const Database=require("better-sqlite3");
  const originalFile = path.join(dir,"fixture-source.sqlite");
  const snapshot=new Database(originalFile);
  snapshot.exec('CREATE TABLE tasks (name TEXT, estimate INTEGER); INSERT INTO tasks VALUES (\'Discussion\', 3);');
  snapshot.close();
  const raw=fs.readFileSync(originalFile);
  assert.deepEqual(await upload("/api/import/sqlite-tables","fixture.sqlite",raw),["tasks"]);
  const result=await upload("/api/import","fixture.sqlite",raw,{table:"tasks"});
  const imported=await request("GET",`/api/databases/${result.rootId}/rows`);
  assert.equal(imported.data.data[0].page_title,"Discussion");
  assert.ok(Object.values(imported.data.data[0].cells).includes(3));
  assert.deepEqual(fs.readFileSync(originalFile),raw);
  assert.equal((await request("GET",`/api/pages/${result.rootId}`,undefined,"b")).status,404);
});

test("a new dashboard is a private full-width page with empty editable columns", async () => {
  const created = await request("POST", "/api/pages", { title: "Dashboard", template: "dashboard" });
  assert.equal(created.status, 201);
  assert.equal(created.data.data.full_width, 1);
  const blocksUrl = `/api/pages/${created.data.data.id}/blocks`;
  const { data: blocks } = (await request("GET", blocksUrl)).data;
  assert.equal(blocks.length, 1);
  assert.deepEqual(blocks[0].content.columns.map((c) => c.blocks), [[], [], []]);
  assert.equal((await request("GET", blocksUrl, undefined, "b")).status, 404);
});

test("sign-in email is private, unique, and usable with the existing password", async () => {
  const password = "synthetic-workspace-test-pass";
  const hash = require("bcryptjs").hashSync(password, 4);
  db.prepare("UPDATE users SET password_hash=? WHERE id IN ('a','b')").run(hash);
  assert.equal((await request("PATCH", "/api/auth/email", {
    email: "one@example.test", currentPassword: "wrong",
  })).status, 403);
  const profile = await request("PATCH", "/api/auth/email", {
    email: " One@Example.Test ", currentPassword: password,
  });
  assert.equal(profile.status, 200);
  assert.equal(profile.data.data.email, "one@example.test");
  assert.equal((await request("PATCH", "/api/auth/email", {
    email: "ONE@example.test", currentPassword: password,
  }, "b")).status, 409);
  const directory = await request("GET", "/api/auth/users", undefined, "b");
  assert.ok(directory.data.data.every((account) => !Object.hasOwn(account, "email")));
  const login = await request("POST", "/api/auth/login", { identifier: "ONE@example.test", password }, null);
  assert.equal(login.status, 200);
  assert.equal(login.data.data.user.id, "a");
  assert.equal((await request("POST", "/api/auth/login", { username: "a", password }, null)).status, 200);
});

test("Google login preserves workspace identity and requires the browser completion code", async (t) => {
  const { OAuth2Client } = require("google-auth-library");
  const configured = ["GOOGLE_SIGNIN_CLIENT_ID", "GOOGLE_SIGNIN_CLIENT_SECRET", "GOOGLE_SIGNIN_SIGNUP_EMAILS", "WORKSPACE_OPEN_SIGNUP", "PUBLIC_APP_URL"];
  const old = Object.fromEntries(configured.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    GOOGLE_SIGNIN_CLIENT_ID: "fixture.google-client",
    GOOGLE_SIGNIN_CLIENT_SECRET: "fixture-only",
    GOOGLE_SIGNIN_SIGNUP_EMAILS: "selected@gmail.com, occupied@gmail.com",
    WORKSPACE_OPEN_SIGNUP: "false",
    PUBLIC_APP_URL: origin,
  });
  t.after(() => {
    for (const key of configured) {
      if (old[key] === undefined) delete process.env[key];
      else process.env[key] = old[key];
    }
  });
  const password = "synthetic-workspace-google-password";
  const hash = require("bcryptjs").hashSync(password, 4);
  db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hash, "a");
  const identityByCode = new Map();
  t.mock.method(OAuth2Client.prototype, "getToken", async ({ code, codeVerifier }) => {
    assert.match(codeVerifier, /^[\w-]{43}$/);
    return { tokens: { id_token: code } };
  });
  t.mock.method(OAuth2Client.prototype, "verifyIdToken", async ({ idToken, audience }) => {
    assert.equal(audience, "fixture.google-client");
    return { getPayload: () => identityByCode.get(idToken) };
  });
  const chooseAccount = async (flow, providerCode, subject = "google-account-a", nonceOverride, email = "a@example.test") => {
    const url = new URL(flow.url);
    assert.equal(url.searchParams.get("scope"), "openid email");
    const nonce = url.searchParams.get("nonce");
    assert.match(nonce, /^[\w-]{43}$/);
    identityByCode.set(providerCode, {
      nonce: nonceOverride ?? nonce, sub: subject, email_verified: true, email,
    });
    const callback = `/api/auth/google/callback?state=${url.searchParams.get("state")}&code=${providerCode}`;
    const result = await request("GET", callback, undefined, null);
    return { ...result, code: result.data.match(/<code>([0-9A-F]{8})<\/code>/)?.[1], callback };
  };
  const startLogin = async () => {
    const response = await request("POST", "/api/auth/google/start", {}, null);
    assert.equal(response.status, 200);
    return response.data.data;
  };

  assert.equal((await request("POST", "/api/auth/google/link", { currentPassword: "wrong" })).status, 403);
  const unlinked = await startLogin();
  const unlinkedAccount = await chooseAccount(unlinked, "before-link");
  assert.equal((await request("POST", "/api/auth/google/complete",
    { ticket: unlinked.ticket, code: unlinkedAccount.code }, null)).status, 403);

  const started = await request("POST", "/api/auth/google/link", { currentPassword: password });
  assert.equal(started.status, 200);
  const flow = started.data.data;
  const confirmed = await chooseAccount(flow, "link-a");
  assert.equal(confirmed.status, 200);
  assert.ok(confirmed.code);
  assert.equal((await request("GET", confirmed.callback, undefined, null)).status, 400);
  assert.equal((await request("POST", "/api/auth/google/link/complete",
    { ticket: flow.ticket, code: confirmed.code }, "b")).status, 410);
  const linked = await request("POST", "/api/auth/google/link/complete", { ticket: flow.ticket, code: confirmed.code });
  assert.equal(linked.data.data.user.id, "a");
  assert.equal(linked.data.data.user.googleLinked, true);

  const invalidNonce = await startLogin();
  assert.equal((await chooseAccount(invalidNonce, "invalid", "google-account-a", "wrong")).status, 400);
  const device = await startLogin();
  const otherBrowser = await chooseAccount(device, "second-device");
  assert.equal((await request("POST", "/api/auth/google/complete",
    { ticket: device.ticket }, null)).status, 400);
  const signedIn = await request("POST", "/api/auth/google/complete",
    { ticket: device.ticket, code: otherBrowser.code }, null);
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.data.data.user.id, "a");
  assert.match(signedIn.cookie, /Max-Age=2592000/);
  assert.equal((await request("POST", "/api/auth/google/complete",
    { ticket: device.ticket, code: otherBrowser.code }, null)).status, 410);
  const unlink = await request("DELETE", "/api/auth/google/link", { currentPassword: password });
  assert.equal(unlink.data.data.user.googleLinked, false);
  assert.equal((await request("GET", "/api/auth/me")).status, 401);
  assert.equal((await request("GET", "/api/auth/me", undefined, null, {
    cookie: signedIn.cookie.split(";")[0],
  })).status, 401);

  const googleLogin = async (subject, email) => {
    const pending = await startLogin();
    const completed = await chooseAccount(pending, subject, subject, undefined, email);
    assert.equal(completed.status, 200);
    return request("POST", "/api/auth/google/complete", { ticket: pending.ticket, code: completed.code }, null);
  };
  db.prepare("UPDATE users SET email=? WHERE id=?").run("occupied@gmail.com", "b");
  assert.equal((await googleLogin("existing-email", "occupied@gmail.com")).status, 403);
  const signup = await googleLogin("new-google-account", "Selected@gmail.com");
  assert.equal(signup.status, 200);
  assert.deepEqual(signup.data.data.user, {
    id: signup.data.data.user.id, username: "selected", email: "selected@gmail.com",
    googleLinked: true, hasPassword: false, workspaceMember: false,
  });
  assert.equal(signup.data.data.token, undefined);
  assert.match(signup.cookie, /HttpOnly/);
  const cookie = signup.cookie.split(";")[0];
  const authenticated = { cookie };
  const profile = await request("GET", "/api/auth/me", undefined, null, authenticated);
  assert.equal(profile.data.data.id, signup.data.data.user.id);
  assert.ok(profile.data.data.sessionExpiresAt > Date.now() + 29 * 86400000);
  const ownerPage = db.prepare("SELECT id FROM pages WHERE owner_id='a' AND sharing='private' LIMIT 1").get().id;
  assert.equal((await request("GET", `/api/pages/${ownerPage}`, undefined, null, authenticated)).status, 404);
  const another = await googleLogin("new-google-account", "selected@gmail.com");
  assert.equal(another.data.data.user.id, signup.data.data.user.id);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email=?").get("selected@gmail.com").n, 1);
  assert.equal((await request("POST", "/api/auth/logout", {}, null, authenticated)).status, 204);
  assert.equal((await request("GET", "/api/auth/me", undefined, null, authenticated)).status, 401);
  db.prepare("UPDATE auth_sessions SET expires_at=? WHERE user_id=?")
    .run(Date.now() - 1, signup.data.data.user.id);
  assert.equal((await request("GET", "/api/auth/me", undefined, null, {
    cookie: another.cookie.split(";")[0],
  })).status, 401);
  process.env.WORKSPACE_OPEN_SIGNUP = "true";
  const open = await googleLogin("open-google-account", "anyone@gmail.com");
  assert.equal(open.status, 200);
  assert.equal(open.data.data.user.email, "anyone@gmail.com");
});

test("email signup accounts have isolated pages and can sign in on a second device", async (t) => {
  const old = process.env.WORKSPACE_OPEN_SIGNUP;
  t.after(() => {
    if (old === undefined) delete process.env.WORKSPACE_OPEN_SIGNUP;
    else process.env.WORKSPACE_OPEN_SIGNUP = old;
  });
  const signup = { email: "independent-workspace-user@gmail.com", password: "synthetic-signup-password" };
  process.env.WORKSPACE_OPEN_SIGNUP = "false";
  assert.equal((await request("POST", "/api/auth/register", signup, null)).status, 403);
  process.env.WORKSPACE_OPEN_SIGNUP = "true";
  assert.equal((await request("POST", "/api/auth/register", { ...signup, email: "malformed" }, null)).status, 400);
  const session = await request("POST", "/api/auth/register", signup, null);
  assert.equal(session.status, 201);
  assert.equal(session.data.data.user.email, signup.email);
  assert.equal(session.data.data.user.workspaceMember, false);
  assert.equal((await request("POST", "/api/auth/register", { ...signup, email: signup.email.toUpperCase() }, null)).status, 409);
  assert.equal((await request("POST", "/api/auth/register", {
    username: signup.email, password: signup.password,
  }, null)).status, 409);
  assert.equal((await request("POST", "/api/auth/register", {
    username: "legacy-signup", password: signup.password,
  }, null)).status, 201);
  const cookie = { cookie: session.cookie.split(";")[0] };
  const own = await request("POST", "/api/pages", { title: "New account page" }, null, cookie);
  assert.equal(own.status, 201);
  const version = db.prepare("SELECT auth_version FROM users WHERE id='a'").get().auth_version;
  tokens.a = jwt.sign({ id: "a", username: "a", version }, process.env.JWT_SECRET);
  const shared = await page("Legacy shared page");
  assert.equal((await request("PATCH", `/api/pages/${shared.id}`, { sharing: "shared" })).status, 200);
  assert.equal((await request("GET", `/api/pages/${shared.id}`, undefined, "b")).status, 200);
  assert.equal((await request("GET", `/api/pages/${shared.id}`, undefined, null, cookie)).status, 404);
  const grant = await request("POST", `/api/permissions/${shared.id}/permissions`, {
    user_id: session.data.data.user.id, level: "view",
  });
  assert.equal(grant.status, 200);
  assert.equal((await request("GET", `/api/pages/${shared.id}`, undefined, null, cookie)).status, 200);
  assert.equal((await request("GET", `/api/pages/${own.data.data.id}`)).status, 404);
  const secondDevice = await request("POST", "/api/auth/login", {
    identifier: signup.email.toUpperCase(), password: signup.password, browserSession: true,
  }, null);
  assert.equal(secondDevice.status, 200);
  const secondCookie = { cookie: secondDevice.cookie.split(";")[0] };
  assert.notEqual(secondCookie.cookie, cookie.cookie);
  assert.equal((await request("GET", `/api/pages/${own.data.data.id}`, undefined, null, secondCookie)).status, 200);
  assert.equal((await request("POST", "/api/auth/logout", {}, null, cookie)).status, 204);
  assert.equal((await request("GET", "/api/auth/me", undefined, null, cookie)).status, 401);
  assert.equal((await request("GET", "/api/auth/me", undefined, null, secondCookie)).status, 200);
});
