// API timestamps and page IDs are not editor content.
function editableBlock(block) {
  return {
    id: block.id,
    type: block.type,
    content: block.content,
    color: block.color || null,
    parent_block_id: block.parent_block_id || null,
  };
}
export const canonicalBlocks = (blocks) =>
  JSON.stringify(blocks.map(editableBlock));

function conflictingEdit() {
  const error = new Error(
    "A shared edit changed the same block or the page order. Download your draft before reloading the page."
  );
  error.response = { status: 409, data: { error: error.message } };
  return error;
}

// A columns block groups child blocks for storage. Independent edits to its
// children can merge as long as the column identities and order are stable.
function mergeColumns(old, ours, theirs) {
  const versions = [old, ours, theirs];
  if (!versions.every((block) => block?.type === "columns" && Array.isArray(block.content?.columns)))
    throw conflictingEdit();
  const shapes = versions.map((block) => {
    const { columns, ...rest } = block.content;
    return {
      block: { ...editableBlock(block), content: rest },
      columns: columns.map(({ blocks, ...column }) => column),
    };
  });
  const fingerprints = shapes.map((shape) => JSON.stringify(shape));
  const shape = fingerprints[0] === fingerprints[1] ? shapes[2]
    : fingerprints[0] === fingerprints[2] || fingerprints[1] === fingerprints[2] ? shapes[1]
    : null;
  const ids = shapes.map((version) => JSON.stringify(version.columns.map((column) => column.id)));
  if (!shape || ids.some((value) => value !== ids[0])) throw conflictingEdit();
  const seen = new Set();
  const columns = shape.columns.map((column, i) => {
    const blocks = mergeDocuments(...versions.map((version) => version.content.columns[i].blocks || []));
    for (const block of blocks) {
      if (seen.has(block.id)) throw conflictingEdit();
      seen.add(block.id);
    }
    return { ...column, blocks };
  });
  return { ...theirs, ...shape.block, content: { ...shape.block.content, columns } };
}

export function mergeDocuments(base, local, remote) {
  const serialize = (block) => block ? JSON.stringify(editableBlock(block)) : null;
  const index = (blocks) => new Map(blocks.map((block) => [block.id, block]));
  const [baseIndex, localIndex, remoteIndex] = [base, local, remote].map(index);
  const ids = new Set([...baseIndex.keys(), ...localIndex.keys(), ...remoteIndex.keys()]);
  const chosen = new Map();
  for (const id of ids) {
    const old = baseIndex.get(id);
    const ours = localIndex.get(id);
    const theirs = remoteIndex.get(id);
    if (serialize(old) === serialize(ours)) {
      if (theirs) chosen.set(id, theirs);
    } else if (serialize(old) === serialize(theirs) || serialize(ours) === serialize(theirs)) {
      if (ours) chosen.set(id, ours);
    } else chosen.set(id, mergeColumns(old, ours, theirs));
  }

  const order = (blocks) => blocks.map((block) => block.id).filter((id) => chosen.has(id));
  const reference = order(base);
  const localOrder = order(local);
  const remoteOrder = order(remote);
  const same = (a, b) => a.length === b.length && a.every((id, i) => id === b[i]);
  if (!same(localOrder, reference) && !same(remoteOrder, reference) && !same(localOrder, remoteOrder))
    throw conflictingEdit();

  const sequence = same(localOrder, reference) ? remoteOrder : localOrder;
  return sequence.map((id) => {
    const block = chosen.get(id);
    if (block.parent_block_id && !chosen.has(block.parent_block_id)) throw conflictingEdit();
    return block;
  });
}

export function createDocumentSaveQueue({
  baseline,
  read,
  write,
  onSaved,
  onError,
  onSaving,
  allowMerge = false,
}) {
  let acknowledged = baseline;
  let revision = null;
  let pending = null;
  let running = null;
  let blocked = null;
  const readState = async () => {
    const state = await read();
    if (!Array.isArray(state.data) || !Number.isInteger(state.revision))
      throw new Error("Could not establish the page revision.");
    return state;
  };
  const refresh = async (snapshot) => {
    const state = await readState();
    const changed = canonicalBlocks(state.data) !== canonicalBlocks(acknowledged);
    if (changed && !allowMerge) throw conflictingEdit();
    const candidate = changed ? mergeDocuments(acknowledged, snapshot, state.data) : snapshot;
    revision = state.revision;
    return { candidate, changed };
  };
  const drain = async () => {
    onSaving(true);
    try {
      while (pending) {
        if (blocked) throw blocked;
        const snapshot = pending;
        pending = null;
        let prepared = revision === null ? await refresh(snapshot) : { candidate: snapshot, changed: false };
        let result;
        try {
          result = await write(prepared.candidate, revision);
        } catch (error) {
          if (error.response?.status !== 409) throw error;
          prepared = await refresh(snapshot);
          result = await write(prepared.candidate, revision);
        }
        if (!Array.isArray(result.data) || !Number.isInteger(result.revision))
          throw new Error("Invalid save response.");
        revision = result.revision;
        acknowledged = result.data;
        if (prepared.changed && pending) {
          try {
            pending = mergeDocuments(snapshot, pending, result.data);
          } catch (error) {
            blocked = error;
            onSaved(snapshot, result.data, { merged: true, draftConflict: true });
            throw error;
          }
        }
        onSaved(snapshot, result.data, { merged: prepared.changed, pending });
      }
    } catch (error) {
      // Force a read on retry if the prior merge found a conflicting server
      // edit. The editor still owns the last visible draft.
      if (error.response?.status === 409) revision = null;
      pending = null;
      onError(error);
    } finally {
      running = null;
      onSaving(false);
    }
  };
  return {
    enqueue(snapshot) {
      pending = snapshot;
      // Yield once so even a synchronous save failure can release the queue.
      if (!running) running = Promise.resolve().then(drain);
      return running;
    },
    async synchronize(current, onRemote) {
      if (running || pending || blocked || canonicalBlocks(current()) !== canonicalBlocks(acknowledged)) return;
      const previous = acknowledged;
      const state = await readState();
      if (running || pending || blocked || previous !== acknowledged ||
          canonicalBlocks(current()) !== canonicalBlocks(previous)) return;
      if (revision !== null && state.revision < revision) return;
      revision = state.revision;
      if (canonicalBlocks(state.data) === canonicalBlocks(previous)) return;
      acknowledged = state.data;
      onRemote(state.data);
    },
  };
}
