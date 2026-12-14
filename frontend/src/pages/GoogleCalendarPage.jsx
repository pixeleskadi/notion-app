import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Sidebar from "../components/layout/Sidebar";
import api from "../utils/api";
const day = (d) => new Date(d).toISOString().slice(0, 10);
export default function GoogleCalendarPage() {
  const [status, setStatus] = useState(null),
    [calendars, setCalendars] = useState([]),
    [selected, setSelected] = useState("primary"),
    [start, setStart] = useState(day(Date.now())),
    [end, setEnd] = useState(day(Date.now() + 30 * 86400000)),
    [events, setEvents] = useState([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [truncated, setTruncated] = useState(false);
  useEffect(() => {
    api
      .get("/calendar/status")
      .then((r) => {
        setStatus(r.data.data);
        if (r.data.data.connected)
          return api
            .get("/calendar/calendars")
            .then((r) => setCalendars(r.data.data));
      })
      .catch((e) => setError(e.response?.data?.error || e.message));
  }, []);
  const load = async () => {
    setError("");
    setBusy(true);
    try {
      const r = await api.get("/calendar/events", {
        params: {
          calendarId: selected,
          start: start + "T00:00:00Z",
          end: end + "T23:59:59Z",
        },
      });
      setEvents(r.data.data.events);
      setTruncated(r.data.data.truncated);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-screen workspace-canvas">
      <Sidebar />
      <main className="ml-60 flex-1 p-8 text-gray-800 dark:text-gray-100 max-w-5xl">
        <div className="flex justify-between">
          <h1 className="text-3xl font-bold">Google Calendar</h1>
          <Link to="/settings" className="text-blue-600">
            Connection settings
          </Link>
        </div>
        <p className="text-gray-500 my-4">
          Read your Google events here. To publish a workspace item, open a
          database item’s properties and choose “Publish to Google Calendar”.
        </p>
        {error && (
          <p role="alert" className="text-red-600 p-3">
            {error}
          </p>
        )}
        {!status?.connected ? (
          <p className="border rounded p-5">
            Connect your account in{" "}
            <Link className="text-blue-600 underline" to="/settings">
              Settings
            </Link>{" "}
            to load events.
          </p>
        ) : (
          <>
            <form
              className="flex flex-wrap gap-3 mb-6"
              onSubmit={(e) => {
                e.preventDefault();
                load();
              }}
            >
              <select
                aria-label="Google calendar"
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
                className="border rounded p-2 bg-transparent"
              >
                {calendars.length ? (
                  calendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.summary}
                    </option>
                  ))
                ) : (
                  <option value="primary">Primary calendar</option>
                )}
              </select>
              <input
                aria-label="From date"
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="border rounded p-2 bg-transparent"
              />
              <input
                aria-label="To date"
                type="date"
                value={end}
                min={start}
                onChange={(e) => setEnd(e.target.value)}
                className="border rounded p-2 bg-transparent"
              />
              <button
                disabled={busy}
                className="px-4 py-2 bg-blue-600 text-white rounded"
              >
                {busy ? "Loading…" : "Load events"}
              </button>
            </form>
            {truncated && (
              <p className="text-amber-700">
                Showing the first 250 events. Choose a shorter date range to see
                fewer events.
              </p>
            )}
            <div className="space-y-2">
              {events.map((e) => (
                <a
                  key={e.id}
                  href={e.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block p-4 border rounded-lg hover:bg-gray-50 dark:hover:bg-gray-900"
                >
                  <strong>{e.title}</strong>
                  <div className="text-sm text-gray-500">
                    {e.start?.date ||
                      new Date(e.start.dateTime).toLocaleString()}{" "}
                    → {e.end?.date || new Date(e.end.dateTime).toLocaleString()}
                  </div>
                </a>
              ))}
              {!busy && !events.length && (
                <p className="text-gray-500">
                  Choose a range and load your events.
                </p>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
