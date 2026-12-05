import React, { useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import {
  dateStart,
  dateEnd,
  parseDay,
  localDate,
  rowTitle,
} from "../../utils/databaseValues";
import { calendarOccurrences } from "../../utils/calendarRecurrence";
export default function CalendarView({
  rows,
  properties,
  onRowClick,
  onNewRow,
  onCellChange,
  onCellsChange,
  readOnly = false,
  config = {},
}) {
  const [anchor, setAnchor] = useState(new Date());
  const [mode, setMode] = useState("month");
  const date =
    properties.find((p) => p.id === config.dateProperty) ||
    properties.find((p) => p.type === "date");
  const first = mode === "month"
    ? new Date(anchor.getFullYear(), anchor.getMonth(), 1)
    : new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  const leading = first.getDay();
  const monthLength = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
  first.setDate(first.getDate() - leading);
  const count = mode === "week" ? 7 : Math.ceil((leading + monthLength) / 7) * 7;
  const days = Array.from({ length: count }, (_, i) =>
    new Date(first.getFullYear(), first.getMonth(), first.getDate() + i),
  );
  const dayKeys = days.map(localDate);
  const endProperty = properties.find((p) => p.id === config.endDateProperty);
  const endFor = (row) =>
    endProperty ? dateStart(row.cells?.[endProperty.id]) : dateEnd(row.cells?.[date?.id]);
  const occurrences = rows.flatMap((row) =>
    calendarOccurrences(dateStart(row.cells?.[date?.id]), endFor(row),
      row.cells?.[config.recurrenceProperty], dayKeys[0], dayKeys.at(-1))
      .map((period) => ({ row, period })),
  );
  const navigate = (direction) => {
    setAnchor((value) => mode === "week"
      ? new Date(value.getFullYear(), value.getMonth(), value.getDate() + 7 * direction)
      : new Date(value.getFullYear(), value.getMonth() + direction, 1));
  };
  const drop = async (e, day) => {
    e.preventDefault();
    if (readOnly || !date) return;
    const row = rows.find((r) => r.id === e.dataTransfer.getData("text/row"));
    if (!row) return;
    const old = row.cells?.[date.id];
    const start = parseDay(old);
    const end = parseDay(endFor(row));
    const dayNumber = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
    const duration = start && end ? dayNumber(end) - dayNumber(start) : 0;
    const shiftedEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + duration);
    const target = localDate(day);
    const next =
      typeof old === "object" && old
        ? {
            ...old,
            start:
              target +
              (old.includeTime && old.start?.includes("T")
                ? "T" + old.start.split("T")[1]
                : ""),
            end: old.end
              ? localDate(shiftedEnd) +
                (old.includeTime && old.end?.includes("T")
                  ? "T" + old.end.split("T")[1]
                  : "")
              : null,
          }
        : target;
    try {
      if (endProperty && end && onCellsChange) {
        const oldEnd = row.cells?.[endProperty.id];
        const shifted = localDate(shiftedEnd);
        await onCellsChange(row.id, {
          [date.id]: next,
          [endProperty.id]:
            typeof oldEnd === "object" && oldEnd
              ? {
                  ...oldEnd,
                  start:
                    shifted +
                    (oldEnd.includeTime && oldEnd.start?.includes("T")
                      ? "T" + oldEnd.start.split("T")[1]
                      : ""),
                }
              : shifted,
        });
      } else await onCellChange(row.id, date.id, next);
    } catch {}
  };
  if (!date)
    return (
      <p className="db-empty">
        Add a Date property, then select it in View settings.
      </p>
    );
  return (
    <div>
      <div className="db-calendar-toolbar">
        <strong>{anchor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</strong>
        <span className="db-muted">{date.name}</span>
        <div className="db-calendar-controls">
          <button type="button" className="db-button" onClick={() => navigate(-1)} aria-label={`Previous ${mode}`}>
            <ChevronLeft size={15} />
          </button>
          <button type="button" className="db-button" onClick={() => setAnchor(new Date())}>Today</button>
          <button type="button" className="db-button" onClick={() => navigate(1)} aria-label={`Next ${mode}`}>
            <ChevronRight size={15} />
          </button>
          <select aria-label="Calendar time range" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="month">Month</option>
            <option value="week">Week</option>
          </select>
        </div>
      </div>
      <div className="db-calendar-scroll">
        <div className="db-calendar-grid">
          <div className="db-calendar-weekdays">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => <span key={name}>{name}</span>)}
          </div>
          {Array.from({ length: count / 7 }, (_, weekIndex) => {
            const week = days.slice(weekIndex * 7, weekIndex * 7 + 7);
            const keys = dayKeys.slice(weekIndex * 7, weekIndex * 7 + 7);
            const weekStart = keys[0];
            const weekEnd = keys[6];
            const events = occurrences
              .filter(({ period }) => period.end >= weekStart && period.start <= weekEnd)
              .map((event) => ({
                ...event,
                start: event.period.start <= weekStart ? 0 : keys.indexOf(event.period.start),
                end: event.period.end >= weekEnd ? 6 : keys.indexOf(event.period.end),
              }))
              .sort((a, b) => a.start - b.start || b.end - a.end);
            const laneEnds = [];
            for (const event of events) {
              const nextLane = laneEnds.findIndex((end) => end < event.start);
              event.lane = nextLane < 0 ? laneEnds.length : nextLane;
              laneEnds[event.lane] = event.end;
            }
            return (
              <div className="db-calendar-week" key={weekStart}>
                {week.map((day, i) => {
                  const key = keys[i];
                  const today = key === localDate(new Date());
                  return (
                    <div key={key} style={{ gridColumn: i + 1 }}
                      className={`db-day ${mode === "month" && day.getMonth() !== anchor.getMonth() ? "outside" : ""}`}
                      onDragOver={(e) => { if (!readOnly) e.preventDefault(); }}
                      onDrop={(e) => drop(e, day)}>
                      <div className="db-calendar-date">
                        {!readOnly && onNewRow && (
                          <button type="button" aria-label={`New item on ${key}`}
                            onClick={() => onNewRow({ [date.id]: key })}><Plus size={13} /></button>
                        )}
                        <time dateTime={key} aria-current={today ? "date" : undefined}>{day.getDate()}</time>
                      </div>
                    </div>
                  );
                })}
                <div className="db-calendar-lanes">
                  {events.map(({ row, period, start, end, lane }) => {
                    const title = rowTitle(row, properties);
                    return (
                      <button key={row.id + ":" + period.index} type="button" className="db-calendar-event"
                        style={{ gridColumn: `${start + 1} / ${end + 2}`, gridRow: lane + 1 }}
                        draggable={!period.index && !readOnly && row.access?.canEdit !== false}
                        onDragStart={(e) => e.dataTransfer.setData("text/row", row.id)}
                        onClick={() => onRowClick(row)} title={title}>
                        {!!period.index && <span aria-label="Recurring occurrence">↻ </span>}{title}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {rows.some((r) => !dateStart(r.cells?.[date.id])) && (
        <div className="py-3">
          <p className="db-muted">No date</p>
          {rows
            .filter((r) => !dateStart(r.cells?.[date.id]))
            .map((r) => (
              <button
                key={r.id}
                className="db-chip mr-1"
                draggable={!readOnly && r.access?.canEdit !== false}
                onDragStart={(e) => e.dataTransfer.setData("text/row", r.id)}
                onClick={() => onRowClick(r)}
              >
                {rowTitle(r, properties)}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
