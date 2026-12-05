function installQueryIndex(db) {
  db.function("workspace_number", {deterministic:true}, (value)=>{
    if (value === null || value === "") return null;
    const number=Number(value);
    return Number.isFinite(number)?number:null;
  });
  db.transaction(()=>{
    db.exec("CREATE INDEX IF NOT EXISTS idx_rows_source_order ON db_rows(database_id,position,created_at,id)");
    if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='workspace_numeric_cells'").get())return;
    db.exec(`
      CREATE TABLE workspace_numeric_cells (
        database_id TEXT NOT NULL,row_id TEXT NOT NULL,property_id TEXT NOT NULL,value REAL NOT NULL,
        PRIMARY KEY(row_id,property_id)
      );
      CREATE INDEX idx_numeric_filter ON workspace_numeric_cells(database_id,property_id,value,row_id);
    `);
    const insert=`INSERT INTO workspace_numeric_cells
      SELECT r.database_id,r.id,cell.key,workspace_number(cell.atom)
      FROM db_rows r JOIN json_each(CASE WHEN json_valid(r.cells) THEN r.cells ELSE '{}' END) cell
      WHERE cell.type IN ('integer','real','text','true','false') AND workspace_number(cell.atom) IS NOT NULL`;
    db.exec(`
      ${insert};
      CREATE TRIGGER query_numeric_insert AFTER INSERT ON db_rows BEGIN ${insert} AND r.id=new.id; END;
      CREATE TRIGGER query_numeric_update AFTER UPDATE OF cells ON db_rows WHEN new.cells IS NOT old.cells BEGIN
        DELETE FROM workspace_numeric_cells WHERE row_id=new.id; ${insert} AND r.id=new.id;
      END;
      CREATE TRIGGER query_numeric_delete AFTER DELETE ON db_rows BEGIN
        DELETE FROM workspace_numeric_cells WHERE row_id=old.id;
      END;
    `);
  })();
}

const operators={">":">","<":"<","≥":">=","≤":"<=","=":"=","≠":"!="};
function numericCandidates(node, definitions, sourceId, normalizeOperator) {
  const group=Array.isArray(node) ? node : node?.and || node?.or;
  if(group) {
    const parts=group.map((child)=>numericCandidates(child,definitions,sourceId,normalizeOperator));
    if(node.or && parts.some((part)=>!part))return null;
    const indexed=parts.filter(Boolean);
    if(!indexed.length)return null;
    return {sql:"("+indexed.map((part)=>part.sql).join(node.or ? " OR ":" AND ")+")",parameters:indexed.flatMap((part)=>part.parameters)};
  }
  if (!node) return null;
  const propertyId=node.propertyId ?? node.propId;
  if(!definitions.some((prop)=>prop.id===propertyId && prop.type==="number"))return null;
  const operator=operators[normalizeOperator(node)];
  const number=Number(node.value);
  if(!operator || node.value==null || node.value==="" || !Number.isFinite(number))return null;
  return {sql:`r.id IN (SELECT row_id FROM workspace_numeric_cells WHERE database_id=? AND property_id=? AND value ${operator} ?)`,parameters:[sourceId,propertyId,number]};
}
module.exports={installQueryIndex,numericCandidates};
