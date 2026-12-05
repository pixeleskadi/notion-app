// A bounded expression interpreter. User input is parsed as data, never JavaScript.
const { RE2 } = require("re2-wasm");
const PRECEDENCE = {
  "===": 3,
  "!==": 3,
  "||": 1,
  or: 1,
  "&&": 2,
  and: 2,
  "==": 3,
  "!=": 3,
  "=": 3,
  ">": 4,
  "<": 4,
  ">=": 4,
  "<=": 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
  "%": 6,
  "^": 7,
};
class FormulaError extends Error {
  constructor(message) {
    super(message);
    this.name = "FormulaError";
  }
}
function parseFormula(expression) {
  if (typeof expression !== "string" || !expression.trim())
    return { kind: "literal", value: null };
  if (expression.length > 4096)
    throw new FormulaError("Expression is too long");
  const tokens = [];
  let offset = 0;
  while (offset < expression.length) {
    const tail = expression.slice(offset);
    const white = /^\s+/.exec(tail);
    if (white) {
      offset += white[0].length;
      continue;
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(tail);
    if (number) {
      tokens.push({ kind: "literal", value: Number(number[0]) });
      offset += number[0].length;
      continue;
    }
    if (tail[0] === '"' || tail[0] === "'") {
      const quote = tail[0];
      let value = "";
      let i = 1;
      for (; i < tail.length && tail[i] !== quote; i++) {
        if (tail[i] === "\\") {
          i++;
          if (i >= tail.length) break;
          value += { n: "\n", t: "\t", r: "\r" }[tail[i]] ?? tail[i];
        } else value += tail[i];
      }
      if (tail[i] !== quote) throw new FormulaError("Unterminated string");
      tokens.push({ kind: "literal", value });
      offset += i + 1;
      continue;
    }
    const name = /^[A-Za-z_][A-Za-z_0-9]*/.exec(tail);
    if (name) {
      tokens.push({ kind: "name", value: name[0] });
      offset += name[0].length;
      continue;
    }
    const operator = /^(?:===|!==|==|!=|>=|<=|&&|\|\||[+*/%^<>=!(),?:.\[\]-])/.exec(tail);
    if (!operator)
      throw new FormulaError(`Unexpected character at ${offset + 1}`);
    tokens.push({ kind: "operator", value: operator[0] });
    offset += operator[0].length;
    if (tokens.length > 1000)
      throw new FormulaError("Expression is too complex");
  }
  let cursor = 0;
  let depth = 0;
  const peek = () => tokens[cursor]?.value;
  const take = (expected) => {
    const t = tokens[cursor++];
    if (!t || (expected && t.value !== expected))
      throw new FormulaError(`Expected ${expected || "expression"}`);
    return t;
  };
  function argumentsUntil(end) {
    const args = [];
    if (peek() !== end) {
      do {
        args.push(expressionAt());
        if (peek() !== ",") break;
        take(",");
      } while (true);
    }
    take(end);
    return args;
  }
  function expressionAt(min = 0) {
    if (++depth > 40) throw new FormulaError("Expression nesting is too deep");
    let left;
    const token = take();
    if (token.kind === "literal")
      left = { kind: "literal", value: token.value };
    else if (token.value === "(") {
      left = expressionAt();
      take(")");
    } else if (token.value === "[") left = { kind: "list", items: argumentsUntil("]") };
    else if (["!", "-", "+", "not"].includes(token.value) && (token.value !== "not" || peek() !== "("))
      left = { kind: "unary", op: token.value, arg: expressionAt(8) };
    else if (token.kind === "name") {
      if (["true", "false", "null"].includes(token.value))
        left = {
          kind: "literal",
          value: { true: true, false: false, null: null }[token.value],
        };
      else {
        if (peek() === "(") {
          take("(");
          left = { kind: "call", name: token.value, args: argumentsUntil(")") };
        } else left = { kind: "variable", name: token.value };
      }
    } else throw new FormulaError("Expected expression");
    while (peek() === ".") {
      take(".");
      const method = take();
      if (method.kind !== "name") throw new FormulaError("Expected a function name");
      take("(");
      left = { kind: "call", name: method.value, args: [left, ...argumentsUntil(")")], method: true };
    }
    while (PRECEDENCE[peek()] !== undefined && PRECEDENCE[peek()] >= min) {
      const op = take().value;
      const right = expressionAt(PRECEDENCE[op] + (op === "^" ? 0 : 1));
      left = { kind: "binary", op, left, right };
    }
    if (min === 0 && peek() === "?") {
      take("?");
      const yes = expressionAt();
      take(":");
      left = { kind: "conditional", test: left, yes, no: expressionAt() };
    }
    depth--;
    return left;
  }
  const ast = expressionAt();
  if (cursor !== tokens.length)
    throw new FormulaError("Unexpected input after expression");
  return ast;
}
const empty = (value) =>
  value === null ||
  value === undefined ||
  value === "" ||
  (Array.isArray(value) && !value.length);
const list = (value) => (Array.isArray(value) ? value : [value]);
function evaluateFormula(
  formula,
  rowCells = {},
  properties = [],
  options = {},
) {
  const ast = typeof formula === "object" ? formula : parseFormula(formula);
  let steps = 0;
  const num = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw new FormulaError("Expected a finite number");
    return n;
  };
  const text = (v) => String(v?.formulaText ?? v ?? "");
  const dateStart = (v) => typeof v === "object" && v ? v.start : v;
  const dateEnd = (v) => typeof v === "object" && v ? (v.end || v.start) : v;
  const dateObject = (v) => {
    const date = new Date(dateStart(v));
    if (v == null || !Number.isFinite(date.getTime())) throw new FormulaError("Invalid date");
    return date;
  };
  const numberList = (values) => values.flat().map(num);
  const median = (...values) => {
    const sorted = numberList(values).sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length ? (sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2 : null;
  };
  const regex = (pattern, flags = "") => {
    const source = text(pattern);
    if (source.length > 256) throw new FormulaError("Regular expression is too long");
    try { return new RE2(source, flags + "u"); }
    catch { throw new FormulaError("Invalid or unsupported regular expression"); }
  };
  const people = (v) => options.person?.(v) || (v && typeof v === "object" ? v : null);
  const functions = {
    prop: (name) => {
      const p = properties.find((p) => p.id === name || p.name === name);
      if (!p) throw new FormulaError(`Unknown property: ${name}`);
      return options.resolve ? options.resolve(p.id) : (rowCells[p.id] ?? null);
    },
    empty: (v) => v === 0 || empty(v),
    add: (a, b) => num(a) + num(b),
    subtract: (a, b) => num(a) - num(b),
    multiply: (a, b) => num(a) * num(b),
    divide: (a, b) => num(b) ? num(a) / num(b) : NaN,
    mod: (a, b) => num(a) % num(b),
    pow: (a, b) => num(a) ** num(b),
    sqrt: (v) => Math.sqrt(num(v)),
    cbrt: (v) => Math.cbrt(num(v)),
    exp: (v) => Math.exp(num(v)),
    ln: (v) => Math.log(num(v)),
    log10: (v) => Math.log10(num(v)),
    log2: (v) => Math.log2(num(v)),
    sign: (v) => Math.sign(num(v)),
    pi: () => Math.PI,
    e: () => Math.E,
    median,
    mean: (...v) => functions.average(...v),
    equal: (a, b) => Object.is(a, b) || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b)),
    unequal: (a, b) => !functions.equal(a, b),
    test: (v, pattern) => regex(pattern).test(text(v)),
    match: (v, pattern) => text(v).match(regex(pattern, "g")) || [],
    repeat: (v, count) => {
      const n = Math.trunc(num(count));
      if (n < 0 || n > 65536 || text(v).length * n > 65536) throw new FormulaError("Repeated text is too large");
      return text(v).repeat(n);
    },
    link: (label, url) => {
      const safe = require("./sanitize").safeUrl(text(url));
      return { formulaText: text(label), ...(safe ? { url: safe } : {}) };
    },
    style: (v, ...styles) => {
      const allowed = /^(?:b|u|i|c|s|(?:gray|brown|orange|yellow|green|blue|purple|pink|red)(?:_background)?)$/;
      return { formulaText: text(v), ...(v?.url ? { url: v.url } : {}), styles: [...new Set([...(v?.styles || []), ...styles.filter((style) => allowed.test(String(style)))])] };
    },
    unstyle: (v, ...styles) => ({ formulaText: text(v), ...(v?.url ? { url: v.url } : {}), styles: styles.length ? (v?.styles || []).filter((s) => !styles.includes(s)) : [] }),
    at: (v, index) => list(v)[Math.trunc(num(index))] ?? null,
    slice: (v, start, end) => list(v).slice(num(start), end === undefined ? undefined : num(end)),
    flat: (v) => list(v).flat(),
    includes: (v, item) => list(v).some((candidate) => functions.equal(candidate, item)),
    id: (v) => v?.id ?? (typeof v === "string" ? v : (options.id ?? null)),
    name: (v) => people(v)?.name || people(v)?.username || "",
    email: (v) => people(v)?.email || "",
    dateStart,
    dateEnd,
    dateRange: (start, end) => {
      if (dateObject(end) < dateObject(start)) throw new FormulaError("Date range ends before it starts");
      return { start: dateStart(start), end: dateStart(end) };
    },
    minute: (v) => dateObject(v).getUTCMinutes(),
    hour: (v) => dateObject(v).getUTCHours(),
    day: (v) => dateObject(v).getUTCDay() || 7,
    date: (v) => dateObject(v).getUTCDate(),
    week: (v) => {
      const d = dateObject(v);
      d.setUTCHours(0, 0, 0, 0);
      d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
      return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
    },
    month: (v) => dateObject(v).getUTCMonth() + 1,
    year: (v) => dateObject(v).getUTCFullYear(),
    parseDate: (v) => {
      if (!/^\d{4}-\d\d-\d\d(?:T.*)?$/.test(text(v))) return null;
      try {
        const parsed = dateObject(v).toISOString();
        return text(v).length === 10 && parsed.slice(0, 10) !== v ? null : parsed;
      } catch { return null; }
    },
    formatNumber: (v, format = "number", precision) => {
      const digits = precision === undefined ? {} : { minimumFractionDigits: Math.max(0, Math.min(20, Math.trunc(num(precision)))) };
      if (digits.minimumFractionDigits !== undefined) digits.maximumFractionDigits = digits.minimumFractionDigits;
      const currencies = { dollar: "USD", euro: "EUR", pound: "GBP", yen: "JPY", rupee: "INR", won: "KRW", yuan: "CNY" };
      return new Intl.NumberFormat("en-US", {
        ...(format === "percent" ? { style: "percent" } : currencies[format] ? { style: "currency", currency: currencies[format] } : {}),
        useGrouping: format !== "number",
        ...digits,
      }).format(num(v));
    },
    not: (v) => !v,
    and: (...a) => a.every(Boolean),
    or: (...a) => a.some(Boolean),
    abs: (v) => Math.abs(num(v)),
    ceil: (v) => Math.ceil(num(v)),
    floor: (v) => Math.floor(num(v)),
    round: (v, digits = 0) => {
      const d = Math.max(-10, Math.min(10, num(digits)));
      return Math.round(num(v) * 10 ** d) / 10 ** d;
    },
    min: (...a) => Math.min(...a.flat().map(num)),
    max: (...a) => Math.max(...a.flat().map(num)),
    sum: (...a) => a.flat().reduce((s, n) => s + num(n), 0),
    average: (...a) => {
      const x = a.flat();
      return x.length ? x.reduce((s, n) => s + num(n), 0) / x.length : null;
    },
    toNumber: num,
    format: (v) => (v === null ? "" : String(v)),
    length: (v) => (v ?? "").length ?? 0,
    upper: (v) => String(v ?? "").toUpperCase(),
    lower: (v) => String(v ?? "").toLowerCase(),
    trim: (v) => String(v ?? "").trim(),
    concat: (...a) =>
      a.every(Array.isArray) ? a.flat() : a.map((v) => v ?? "").join(""),
    contains: (v, x) =>
      Array.isArray(v) ? v.includes(x) : String(v ?? "").includes(String(x)),
    replace: (v, from, to) => text(v).replace(regex(from), text(to)),
    replaceAll: (v, from, to) => text(v).replace(regex(from, "g"), text(to)),
    substring: (v, start, end) =>
      String(v ?? "").slice(
        num(start),
        end === undefined ? undefined : num(end),
      ),
    split: (v, separator) => String(v ?? "").split(String(separator)),
    join: (v, separator = ", ") => list(v).join(String(separator)),
    first: (v) => list(v)[0] ?? null,
    last: (v) => list(v).at(-1) ?? null,
    unique: (v) => [...new Set(list(v))],
    sort: (v) => [...list(v)].sort(),
    reverse: (v) => [...list(v)].reverse(),
    now: () => options.now || new Date().toISOString(),
    today: () => (options.now || new Date().toISOString()).slice(0, 10),
    dateAdd: (v, amount, unit) => dateShift(v, amount, unit),
    dateSubtract: (v, amount, unit) => dateShift(v, -num(amount), unit),
    dateBetween: (a, b, unit = "days") => {
      const divisor = {
        minutes: 60000,
        hours: 3600000,
        days: 86400000,
        weeks: 604800000,
      }[unit];
      if (!divisor) throw new FormulaError("Unsupported date unit");
      const result = (Date.parse(a) - Date.parse(b)) / divisor;
      if (!Number.isFinite(result)) throw new FormulaError("Invalid date");
      return Math.trunc(result);
    },
    formatDate: (v, format = "YYYY-MM-DD") => {
      const d = dateObject(v);
      const iso = d.toISOString();
      const values = {
        YYYY: iso.slice(0,4), YY: iso.slice(2,4), MM: iso.slice(5,7), M: d.getUTCMonth()+1,
        DD: iso.slice(8,10), D: d.getUTCDate(), HH: iso.slice(11,13), H: d.getUTCHours(),
        hh: String(d.getUTCHours()%12 || 12).padStart(2,"0"), h: d.getUTCHours()%12 || 12,
        mm: iso.slice(14,16), ss: iso.slice(17,19), A: d.getUTCHours() < 12 ? "AM" : "PM",
        MMM: d.toLocaleString("en", {month:"short",timeZone:"UTC"}), MMMM: d.toLocaleString("en", {month:"long",timeZone:"UTC"}),
        ddd: d.toLocaleString("en", {weekday:"short",timeZone:"UTC"}), dddd: d.toLocaleString("en", {weekday:"long",timeZone:"UTC"}),
      };
      return text(format).replace(/\[([^\]]*)\]|YYYY|MMMM|dddd|MMM|ddd|YY|MM|DD|HH|hh|mm|ss|[MDHhA]/g, (_, literal) => literal ?? values[_]);
    },
    timestamp: (v) => dateObject(v).getTime(),
    fromTimestamp: (v) => new Date(num(v)).toISOString(),
  };
  function dateShift(value, amount, unit) {
    const d = dateObject(value);
    const units = {
      minutes: "Minutes",
      hours: "Hours",
      days: "Date",
      weeks: "Date",
      months: "Month",
      years: "FullYear",
    };
    if (!units[unit] || !Number.isFinite(d.getTime()))
      throw new FormulaError("Invalid date or unit");
    const key = units[unit];
    d[`setUTC${key}`](
      d[`getUTC${key}`]() + num(amount) * (unit === "weeks" ? 7 : 1),
    );
    return d.toISOString();
  }
  function evaluate(n, scope = new Map()) {
    const run = (node) => evaluate(node, scope);
    if (++steps > 1000) throw new FormulaError("Evaluation limit exceeded");
    if (n.kind === "literal") return n.value;
    if (n.kind === "list") return n.items.map(run);
    if (n.kind === "variable") {
      if (!scope.has(n.name)) throw new FormulaError(`Unknown name: ${n.name}`);
      return scope.get(n.name);
    }
    if (n.kind === "unary") {
      const v = run(n.arg);
      return n.op === "!" || n.op === "not"
        ? !v
        : n.op === "-"
          ? -num(v)
          : num(v);
    }
    if (n.kind === "conditional")
      return run(n.test) ? run(n.yes) : run(n.no);
    if (n.kind === "call") {
      if (n.name === "if") {
        if (n.args.length !== 3)
          throw new FormulaError("if expects three arguments");
        return run(n.args[0]) ? run(n.args[1]) : run(n.args[2]);
      }
      if (n.name === "ifs") {
        for (let i = 0; i < n.args.length - 1; i += 2)
          if (run(n.args[i])) return run(n.args[i + 1]);
        return n.args.length % 2 ? run(n.args.at(-1)) : null;
      }
      if (n.name === "let" || n.name === "lets") {
        if (n.args.length < 3 || n.args.length % 2 === 0 || (n.name === "let" && n.args.length !== 3))
          throw new FormulaError("Expected name/value pairs followed by an expression");
        const nested = new Map(scope);
        for (let i = 0; i < n.args.length - 1; i += 2) {
          if (n.args[i].kind !== "variable") throw new FormulaError("Expected a variable name");
          nested.set(n.args[i].name, evaluate(n.args[i + 1], nested));
        }
        return evaluate(n.args.at(-1), nested);
      }
      if (["map", "filter", "find", "findIndex", "some", "every"].includes(n.name)) {
        const values = run(n.args[0]);
        if (!Array.isArray(values) || n.args.length !== 2) throw new FormulaError("Expected a list and an expression");
        const lambda = (current, index) => evaluate(n.args[1], new Map([...scope, ["current", current], ["index", index]]));
        const answer = values[n.name](lambda);
        return answer ?? null;
      }
      if (n.method && n.name === "prop") {
        const row = run(n.args[0]);
        if (!options.relatedProperty || n.args.length !== 2) throw new FormulaError("Expected a related page and property name");
        return options.relatedProperty(row, run(n.args[1]));
      }
      if (!Object.hasOwn(functions, n.name))
        throw new FormulaError(`Unsupported function: ${n.name}`);
      return functions[n.name](...n.args.map(run));
    }
    const a = run(n.left);
    if (n.op === "&&" || n.op === "and") return Boolean(a && run(n.right));
    if (n.op === "||" || n.op === "or") return Boolean(a || run(n.right));
    const b = run(n.right);
    switch (n.op) {
      case "+":
        return typeof a === "string" || typeof b === "string"
          ? String(a ?? "") + String(b ?? "")
          : num(a) + num(b);
      case "-":
        return num(a) - num(b);
      case "*":
        return num(a) * num(b);
      case "/":
        if (!num(b)) throw new FormulaError("Division by zero");
        return num(a) / num(b);
      case "%":
        if (!num(b)) throw new FormulaError("Division by zero");
        return num(a) % num(b);
      case "^":
        return num(a) ** num(b);
      case "=":
      case "==":
      case "===":
        return functions.equal(a, b);
      case "!=":
      case "!==":
        return functions.unequal(a, b);
      case ">":
        return a > b;
      case "<":
        return a < b;
      case ">=":
        return a >= b;
      case "<=":
        return a <= b;
      default:
        throw new FormulaError("Unsupported operator");
    }
  }
  const result = evaluate(ast);
  if (typeof result === "number" && !Number.isFinite(result))
    throw new FormulaError("Result is not finite");
  if (JSON.stringify(result)?.length > 65536)
    throw new FormulaError("Result is too large");
  return result;
}
module.exports = { evaluateFormula, parseFormula, FormulaError };
