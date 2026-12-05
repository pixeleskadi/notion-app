import React, { useEffect, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";

export default function FocusTimerBlock({ block, canEdit, onUpdate }) {
  const minutes = Math.min(120, Math.max(1, Math.round(Number(block.content?.minutes) || 25)));
  const [remaining, setRemaining] = useState(null);
  const [deadline, setDeadline] = useState(null);
  const seconds = remaining ?? minutes * 60;

  useEffect(() => {
    if (!deadline) return;
    const tick = () => {
      const next = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemaining(next);
      if (next === 0) setDeadline(null);
    };
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [deadline]);

  const toggle = () => {
    if (deadline) {
      setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      setDeadline(null);
      return;
    }
    const duration = seconds || minutes * 60;
    setRemaining(duration);
    setDeadline(Date.now() + duration * 1000);
  };
  const reset = () => {
    setDeadline(null);
    setRemaining(null);
  };

  return (
    <section className="workspace-timer" aria-label="Focus timer">
      <div>
        <p className="workspace-timer-label">Focus timer</p>
        <p className="workspace-timer-count" role="timer">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </p>
        <span className="sr-only" aria-live="polite">{seconds === 0 ? "Focus session finished" : ""}</span>
      </div>
      <div className="workspace-timer-controls">
        {canEdit && (
          <label className="workspace-timer-duration">
            <select aria-label="Focus session length" value={minutes}
              onChange={(event) => { reset(); onUpdate({ minutes: Number(event.target.value) }); }}>
              {[...new Set([5, 15, 25, 45, 60, minutes])].sort((a, b) => a - b).map((value) => (
                <option key={value} value={value}>{value} min</option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={toggle} aria-label={deadline ? "Pause focus timer" : "Start focus timer"}>
          {deadline ? <Pause size={17} /> : <Play size={17} />}
        </button>
        <button type="button" onClick={reset} aria-label="Reset focus timer"><RotateCcw size={17} /></button>
      </div>
    </section>
  );
}
