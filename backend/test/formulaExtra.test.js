const assert=require("node:assert/strict");
const test=require("node:test");
const {evaluateFormula}=require("../utils/formulaEngine");

test("formula scopes, list pipelines and chained related properties are deterministic",()=>{
  assert.equal(evaluateFormula('lets(rate, 2, values, [1, 2, 3], values.filter(current >= 2).map(current * rate + index).sum())'),11);
  assert.equal(evaluateFormula('prop("Tasks").filter(current.prop("State") !== "Done").length()', {tasks:["a","b"]},[{id:"tasks",name:"Tasks"}],{
    relatedProperty:(id,field)=>field==="State" && id==="a" ? "Done" : "Open"
  }),1);
  assert.equal(evaluateFormula("let(current, 10, [1,2].map(current).sum() + current)"),13);
});
test("formula regexes, date formats and style values are bounded",()=>{
  assert.deepEqual(evaluateFormula(String.raw`match("item 123, item 456", "\\d+")`),["123","456"]);
  assert.equal(evaluateFormula('formatDate(parseDate("2026-12-04"), "MMM DD YYYY")'),"Dec 04 2026");
  assert.equal(evaluateFormula('parseDate("2026-02-29")'),null);
  assert.deepEqual(evaluateFormula('style(link("Page", "https://example.com"), "b", "unknown")'),{
    formulaText:"Page",url:"https://example.com",styles:["b"],
  });
  assert.throws(()=>evaluateFormula('repeat("hello", 1000000)'),/too large/);
  assert.throws(()=>evaluateFormula('["a"].constructor("globalThis")'),/Unsupported function/);
});
