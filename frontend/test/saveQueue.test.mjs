import test from "node:test";
import assert from "node:assert/strict";
import { createDocumentSaveQueue, mergeDocuments } from "../src/components/blocks/documentSaveQueue.js";
const block = (text) => [{ id: "a", type: "text", content: text }];
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

test("serializes writes, coalesces queued drafts and preserves acknowledged revision", async () => {
  const gate = deferred();
  const started = deferred();
  const calls = [];
  const saved = [];
  const errors = [];
  const queue = createDocumentSaveQueue({
    baseline: block("old"),
    read: async () => ({ data: block("old"), revision: 3 }),
    write: async (snapshot, revision) => {
      calls.push([snapshot[0].content, revision]);
      if (calls.length === 1) {
        started.resolve();
        await gate.promise;
      }
      return { data: snapshot, revision: revision + 1 };
    },
    onSaved: (...args) => saved.push(args),
    onError: (e) => errors.push(e),
    onSaving: () => {},
  });
  const done = queue.enqueue(block("one"));
  await started.promise;
  queue.enqueue(block("two"));
  queue.enqueue(block("three"));
  gate.resolve();
  await done;
  assert.deepEqual(calls, [
    ["one", 3],
    ["three", 4],
  ]);
  assert.equal(saved.length, 2);
  assert.deepEqual(errors, []);
});

test("metadata revision conflicts retry only with unchanged server blocks", async () => {
  let reads = 0;
  const calls = [];
  const errors = [];
  const queue = createDocumentSaveQueue({
    baseline: block("old"),
    read: async () => ({ data: block("old"), revision: ++reads }),
    write: async (snapshot, revision) => {
      calls.push(revision);
      if (calls.length === 1) throw { response: { status: 409 } };
      return { data: snapshot, revision: revision + 1 };
    },
    onSaved: () => {},
    onError: (e) => errors.push(e),
    onSaving: () => {},
  });
  await queue.enqueue(block("draft"));
  assert.deepEqual(calls, [1, 2]);
  assert.deepEqual(errors, []);
});

test("concurrent document changes retain the local draft and never retry overwrite", async () => {
  let reads = 0;
  let writes = 0;
  const errors = [];
  const draft = block("draft");
  const queue = createDocumentSaveQueue({
    baseline: block("old"),
    read: async () => ({
      data: block(++reads === 1 ? "old" : "remote"),
      revision: reads,
    }),
    write: async () => {
      writes++;
      throw { response: { status: 409 } };
    },
    onSaved: () => assert.fail("must not acknowledge unsaved content"),
    onError: (e) => errors.push(e),
    onSaving: () => {},
  });
  await queue.enqueue(draft);
  assert.equal(writes, 1);
  assert.equal(errors[0].response.status, 409);
  assert.equal(draft[0].content, "draft");
});

test("a failed request can retry the current visible snapshot", async () => {
  let writes = 0;
  const saved = [];
  const statuses = [];
  const queue = createDocumentSaveQueue({
    baseline: block("old"),
    read: async () => ({ data: block("old"), revision: 2 }),
    write: async (snapshot) => {
      if (++writes === 1) throw new Error("offline");
      return { data: snapshot, revision: 3 };
    },
    onSaved: (snapshot) => saved.push(snapshot),
    onError: () => {},
    onSaving: (value) => statuses.push(value),
  });
  await queue.enqueue(block("one"));
  await queue.enqueue(block("newest"));
  assert.equal(saved[0][0].content, "newest");
  assert.deepEqual(statuses, [true, false, true, false]);
});

test("shared pages merge edits to different blocks across two clients", async () => {
  const baseline = [
    { id: "a", type: "text", content: "Plan" },
    { id: "b", type: "text", content: "Notes" },
  ];
  let server = { data: baseline, revision: 1 };
  const make = () => createDocumentSaveQueue({
    baseline,
    allowMerge: true,
    read: async () => server,
    write: async (data, revision) => {
      if (server.revision !== revision) throw { response: { status: 409 } };
      server = { data, revision: revision + 1 };
      return server;
    },
    onSaved: () => {},
    onSaving: () => {},
    onError: (error) => assert.fail(error.message),
  });
  const first = make(), second = make();
  await Promise.all([
    first.enqueue([{ ...baseline[0], content: "Mac plan" }, baseline[1]]),
    second.enqueue([baseline[0], { ...baseline[1], content: "Windows notes" }]),
  ]);
  assert.deepEqual(server.data.map((item) => item.content), ["Mac plan", "Windows notes"]);
  assert.equal(server.revision, 3);
});

test("a queued follow-up retains edits merged from the other client", async () => {
  const baseline = [
    { id: "a", type: "text", content: "Plan" },
    { id: "b", type: "text", content: "Notes" },
  ];
  const remote = [{ ...baseline[0], content: "Mac plan" }, baseline[1]];
  const start = deferred();
  const release = deferred();
  let server = { data: remote, revision: 2 };
  const candidate = createDocumentSaveQueue({
    baseline,
    allowMerge: true,
    read: async () => server,
    write: async (data, revision) => {
      assert.equal(revision, server.revision);
      if (revision === 2) {
        start.resolve();
        await release.promise;
      }
      server = { data, revision: revision + 1 };
      return server;
    },
    onSaved: () => {},
    onSaving: () => {},
    onError: (error) => assert.fail(error.message),
  });
  const done = candidate.enqueue([baseline[0], { ...baseline[1], content: "Windows note 1" }]);
  await start.promise;
  candidate.enqueue([baseline[0], { ...baseline[1], content: "Windows note 2" }]);
  release.resolve();
  await done;
  assert.deepEqual(server.data.map((item) => item.content), ["Mac plan", "Windows note 2"]);
});

test("live refresh applies clean remote changes and leaves a dirty local draft alone", async () => {
  let visible = block("Clean"), pendingRead;
  const read = async () => pendingRead ?? { data: block("Remote"), revision: 6 };
  const queue = createDocumentSaveQueue({
    baseline: visible,
    allowMerge: true,
    read,
    write: async () => assert.fail("Refresh must not write blocks"),
    onSaved: () => {},
    onSaving: () => {},
    onError: (error) => assert.fail(error.message),
  });
  await queue.synchronize(() => visible, (latest) => { visible = latest; });
  assert.deepEqual(visible, block("Remote"));

  const delayed = deferred();
  pendingRead = delayed.promise;
  const sync = queue.synchronize(() => visible, () => assert.fail("A draft must not be overwritten"));
  visible = block("Local draft");
  delayed.resolve({ data: block("New remote"), revision: 7 });
  await sync;
  assert.deepEqual(visible, block("Local draft"));
});

test("changes in separate dashboard columns merge without overwriting each other", () => {
  const dashboard = (left, right) => [{
    id: "layout",
    type: "columns",
    content: {
      columns: [
        { id: "left", width: 1, blocks: [{ id: "a", type: "text", content: left }] },
        { id: "right", width: 3, blocks: [{ id: "b", type: "text", content: right }] },
      ],
    },
  }];
  const initial = dashboard("old left", "old right");
  const result = mergeDocuments(initial, dashboard("new left", "old right"), dashboard("old left", "new right"));
  assert.deepEqual(result[0].content.columns, dashboard("new left", "new right")[0].content.columns);
  assert.throws(() => mergeDocuments(initial, dashboard("first", "old right"), dashboard("second", "old right")),
    (error) => error.response.status === 409);
});
