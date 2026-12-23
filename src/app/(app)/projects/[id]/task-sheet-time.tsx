"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Clock, Pause, Play, Plus, Target, Timer, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { TimeLog } from "@/lib/task-extras";
import { deleteTimeLog, logTime, setEstimate } from "./task-extras-actions";

function formatMinutes(mins: number) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function formatTimer(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

const QUICK_TIMES = [
  { label: "15m", minutes: 15 },
  { label: "30m", minutes: 30 },
  { label: "1h", minutes: 60 },
  { label: "2h", minutes: 120 },
];

export function TaskTimePanel({
  projectId,
  taskId,
  estimateMinutes,
  timeLogs,
  onEstimateChange,
  onTimeLogsChange,
}: {
  projectId: string;
  taskId: string;
  estimateMinutes: number | null;
  timeLogs: TimeLog[];
  onEstimateChange: (minutes: number | null) => void;
  onTimeLogsChange: (logs: TimeLog[]) => void;
}) {
  const [minutesInput, setMinutesInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [estimateInput, setEstimateInput] = useState(
    estimateMinutes ? String(estimateMinutes) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const prevTaskId = useRef(taskId);
  useEffect(() => {
    if (prevTaskId.current !== taskId) {
      prevTaskId.current = taskId;
      setEstimateInput(estimateMinutes ? String(estimateMinutes) : "");
      setMinutesInput("");
      setNoteInput("");
      setError(null);
      setTimerRunning(false);
      setTimerSeconds(0);
      setTimerStartedAt(null);
    }
  }, [taskId, estimateMinutes]);
  const [pending, startTransition] = useTransition();

  // Timer state
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerStartedAt, setTimerStartedAt] = useState<number | null>(null);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = setInterval(() => {
      if (timerStartedAt) {
        setTimerSeconds(Math.floor((Date.now() - timerStartedAt) / 1000));
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [timerRunning, timerStartedAt]);

  const loggedTotal = timeLogs.reduce((sum, l) => sum + l.minutes, 0);
  const estimateNum = estimateMinutes ?? 0;
  const progressPct = estimateNum > 0 ? Math.min(100, Math.round((loggedTotal / estimateNum) * 100)) : 0;
  const isOverEstimate = estimateNum > 0 && loggedTotal > estimateNum;

  function doLogTime(minutes: number, note?: string) {
    if (!minutes || minutes <= 0) return;
    setError(null);
    startTransition(async () => {
      const result = await logTime(projectId, taskId, minutes, note || undefined);
      if ("error" in result && result.error) {
        setError(result.error);
      } else if (result.data) {
        onTimeLogsChange([result.data as unknown as TimeLog, ...timeLogs]);
        setMinutesInput("");
        setNoteInput("");
      }
    });
  }

  function handleLogTime() {
    const minutes = parseInt(minutesInput, 10);
    doLogTime(minutes, noteInput);
  }

  function handleDeleteLog(logId: string) {
    setError(null);
    onTimeLogsChange(timeLogs.filter((l) => l.id !== logId));
    startTransition(async () => {
      const result = await deleteTimeLog(projectId, logId);
      if (result && "error" in result && result.error) {
        onTimeLogsChange(timeLogs);
        setError(result.error);
      }
    });
  }

  function handleSetEstimate() {
    const minutes = estimateInput ? parseInt(estimateInput, 10) : null;
    if (minutes !== estimateMinutes) {
      setError(null);
      onEstimateChange(minutes);
      startTransition(async () => {
        const result = await setEstimate(projectId, taskId, minutes);
        if (result && "error" in result && result.error) {
          setError(result.error);
        }
      });
    }
  }

  function handleStartTimer() {
    setTimerRunning(true);
    setTimerStartedAt(Date.now());
    setTimerSeconds(0);
  }

  function handleStopTimer() {
    setTimerRunning(false);
    const minutes = Math.max(1, Math.round(timerSeconds / 60));
    setTimerSeconds(0);
    setTimerStartedAt(null);
    doLogTime(minutes, "Timed entry");
  }

  function handleCancelTimer() {
    setTimerRunning(false);
    setTimerSeconds(0);
    setTimerStartedAt(null);
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Error */}
      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
          <button
            onClick={() => setError(null)}
            className="ml-2 text-destructive/70 underline hover:text-destructive"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Estimate section */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3">
        <div className="flex items-center gap-2">
          <Target className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium">Estimate</span>
        </div>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={0}
            value={estimateInput}
            onChange={(e) => setEstimateInput(e.target.value)}
            onBlur={handleSetEstimate}
            onKeyDown={(e) => e.key === "Enter" && handleSetEstimate()}
            placeholder="0"
            className="h-8 w-24 text-sm"
          />
          <span className="text-sm text-muted-foreground">minutes</span>
        </div>

        {/* Progress against estimate */}
        {estimateNum > 0 && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">
                {formatMinutes(loggedTotal)} / {formatMinutes(estimateNum)}
              </span>
              <span
                className={`font-medium ${
                  isOverEstimate
                    ? "text-red-600 dark:text-red-400"
                    : progressPct >= 80
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-muted-foreground"
                }`}
              >
                {progressPct}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isOverEstimate
                    ? "bg-red-500 dark:bg-red-400"
                    : progressPct >= 80
                      ? "bg-amber-500 dark:bg-amber-400"
                      : "bg-primary"
                }`}
                style={{ width: `${Math.min(100, progressPct)}%` }}
              />
            </div>
            {isOverEstimate && (
              <p className="text-[11px] text-red-600 dark:text-red-400">
                Over estimate by {formatMinutes(loggedTotal - estimateNum)}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Timer */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3">
        <div className="flex items-center gap-2">
          <Timer className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium">Timer</span>
        </div>

        {timerRunning ? (
          <div className="flex flex-col items-center gap-3 py-2">
            <div className="font-mono text-2xl font-semibold tabular-nums tracking-wider text-primary">
              {formatTimer(timerSeconds)}
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={handleStopTimer}
                className="gap-1.5"
              >
                <Pause className="size-3.5" />
                Stop & Log
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={handleCancelTimer}
                className="text-muted-foreground"
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={handleStartTimer}
            className="w-full gap-1.5"
          >
            <Play className="size-3.5" />
            Start timer
          </Button>
        )}
      </div>

      {/* Manual log */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3">
        <div className="flex items-center gap-2">
          <Plus className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium">Log time manually</span>
        </div>

        {/* Quick buttons */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK_TIMES.map((qt) => (
            <Button
              key={qt.label}
              size="sm"
              variant="outline"
              onClick={() => doLogTime(qt.minutes)}
              disabled={pending}
              className="h-7 px-3 text-xs"
            >
              +{qt.label}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={1}
            value={minutesInput}
            onChange={(e) => setMinutesInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleLogTime()}
            placeholder="Minutes"
            className="h-8 w-24 text-sm"
          />
          <Input
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleLogTime()}
            placeholder="Note (optional)"
            className="h-8 flex-1 text-sm"
          />
          <Button
            size="sm"
            onClick={handleLogTime}
            disabled={pending || !minutesInput}
          >
            Log
          </Button>
        </div>
      </div>

      {/* Time log entries */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-muted-foreground" />
            <span className="text-sm font-medium">Time logged</span>
          </div>
          <span className="text-sm font-medium text-muted-foreground">
            {formatMinutes(loggedTotal)} total
          </span>
        </div>

        {timeLogs.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-5 text-center">
            <div className="flex size-9 items-center justify-center rounded-full bg-muted">
              <Clock className="size-4 text-muted-foreground" />
            </div>
            <p className="text-xs text-muted-foreground">
              No time logged yet. Use the timer or log manually.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1 rounded-lg border">
            {timeLogs.map((log, idx) => (
              <div
                key={log.id}
                className={`group flex items-center justify-between px-3 py-2 ${
                  idx > 0 ? "border-t" : ""
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="min-w-[3rem] text-sm font-medium">
                    {formatMinutes(log.minutes)}
                  </span>
                  <div className="flex flex-col">
                    <span className="text-xs text-muted-foreground">
                      {log.user?.full_name ?? "Someone"}
                    </span>
                    {log.note && (
                      <span className="text-[11px] text-muted-foreground/70">{log.note}</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    {new Date(log.logged_at).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                  <button
                    onClick={() => handleDeleteLog(log.id)}
                    className="shrink-0 rounded p-0.5 text-muted-foreground/0 transition-colors hover:text-destructive group-hover:text-muted-foreground/50"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
