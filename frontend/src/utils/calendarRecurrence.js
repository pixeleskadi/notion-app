const day = 86400000;
const stamp = (value) => Date.parse(String(value ?? "").slice(0, 10) + "T00:00:00Z");

export function calendarOccurrences(start, end, rule, from, until) {
  const first = stamp(start), last = stamp(end), lower = stamp(from), upper = stamp(until);
  if (!Number.isFinite(first) || !Number.isFinite(lower) || !Number.isFinite(upper) || upper < lower) return [];
  const duration = Number.isFinite(last) ? Math.max(0, last - first) : 0;
  const results = [];
  const add = (date,index) => {
    if (date <= upper && date + duration >= lower && Number.isFinite(date)) results.push({
      start: new Date(date).toISOString().slice(0,10),
      end: new Date(date + duration).toISOString().slice(0,10),
      index,
    });
  };
  const match = String(rule || "").trim().match(/^(daily|weekly|monthly)(?:\s+every\s+([1-9]\d?))?(?:\s+(?:until\s+(\d{4}-\d{2}-\d{2})|count\s+([1-9]\d{0,3})))?$/i);
  if (!match) {
    add(first,0);
    return results;
  }
  const interval = Number(match[2] || 1);
  const stop = match[3] ? stamp(match[3]) : Infinity;
  const max = Number(match[4] || Infinity);
  const unit = match[1].toLowerCase();
  if (unit === "monthly") {
    const date=new Date(first), after=new Date(lower-duration);
    const months=(after.getUTCFullYear()-date.getUTCFullYear())*12 + after.getUTCMonth()-date.getUTCMonth();
    for(let i=Math.max(0,Math.floor(months/interval)-1);i<max && results.length<200;i++){
      const occurrence=new Date(first);
      occurrence.setUTCDate(1);
      occurrence.setUTCMonth(occurrence.getUTCMonth()+i*interval);
      if (!Number.isFinite(occurrence.getTime()) || occurrence.getTime() > Math.min(upper,stop)) break;
      const month=occurrence.getUTCMonth();
      occurrence.setUTCDate(date.getUTCDate());
      if (occurrence.getUTCMonth()===month && occurrence.getTime()<=stop) add(occurrence.getTime(),i);
    }
  } else {
    const step=interval * (unit==="weekly"?7:1) * day;
    for(let i=Math.max(0,Math.ceil((lower-duration-first)/step));i<max && results.length<200;i++){
      const date=first+i*step;
      if(date>Math.min(upper,stop))break;
      add(date,i);
    }
  }
  return results;
}
