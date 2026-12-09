/**
 * Product graphics for the public pages.
 *
 * DESIGN.md §8: "the graphics are miniature product experiences, not decorative
 * stock icons." Everything here is drawn from what this product actually does —
 * the real status labels seeded in `schema.sql` (Not Started → Done), the real
 * hierarchy (Organization → Folder → Assignment → Sub-Assignment → Category → Task), the real roles
 * (Admin / Manager / Member) and the real views (Table, Kanban, Dashboard).
 *
 * Nothing here invents a capability the app does not have, and nothing here
 * states a metric as fact — the figures are structural placeholders inside an
 * illustration, labelled as a sample where they could be mistaken for live data.
 *
 * These are all server-renderable (no `"use client"`): the entrance animation is
 * applied by a `Reveal` wrapper in the page, not by runtime code here.
 */

import {
  CalendarClock,
  CheckCircle2,
  FolderKanban,
  LayoutDashboard,
  ShieldCheck,
  Table2,
  UserRound,
} from "lucide-react";

import { cn } from "@/lib/utils";

/* ── shared atoms ─────────────────────────────────────────────────────────── */

function StatusDot({ className }: { className?: string }) {
  return <span className={cn("size-1.5 shrink-0 rounded-full", className)} />;
}

function MiniRow({
  label,
  status,
  dot,
  muted = false,
  active = false,
}: {
  label: string;
  status: string;
  dot: string;
  muted?: boolean;
  active?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-[10px] border px-2.5 py-2 transition-colors",
        active
          ? "border-primary/25 bg-primary/[0.06]"
          : "border-border/70 bg-background",
        muted && "opacity-60",
      )}
    >
      <StatusDot className={dot} />
      <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-foreground">
        {label}
      </span>
      <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
        {status}
      </span>
    </div>
  );
}

/* ── 1. Task list — the table view in miniature ───────────────────────────── */

export function TaskListPreview() {
  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center gap-1.5">
        <Table2 className="size-3.5 text-primary" aria-hidden="true" />
        <span className="text-[11px] font-semibold tracking-tight text-foreground">
          Table view
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        <MiniRow label="Draft Q1 brief" status="Done" dot="bg-chart-1" />
        <MiniRow label="Client feedback" status="In Progress" dot="bg-chart-2" active />
        <MiniRow label="Publish recap" status="Not Started" dot="bg-muted-foreground" muted />
      </div>

      <div className="mt-auto flex items-center justify-between border-t border-border/70 pt-2.5">
        <span className="text-[10px] text-muted-foreground">Grouped by category</span>
        <span className="text-[10px] font-semibold tabular-nums text-primary">3 of 8</span>
      </div>
    </div>
  );
}

/* ── 2. Completion chart — the dashboard in miniature ─────────────────────── */

export function CompletionChart() {
  // A fixed, illustrative shape — not live data, and labelled as a sample.
  const points = [20, 34, 28, 46, 52, 68, 74, 88];
  const path = points
    .map((p, i) => {
      const x = (i / (points.length - 1)) * 100;
      const y = 100 - p;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const area = `${path} L100,100 L0,100 Z`;

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <LayoutDashboard className="size-3.5 text-primary" aria-hidden="true" />
          <span className="text-[11px] font-semibold tracking-tight text-foreground">
            Completion
          </span>
        </div>
        <CheckCircle2 className="size-3.5 text-primary/70" aria-hidden="true" />
      </div>

      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="h-16 w-full"
        role="img"
        aria-label="Sample chart showing task completion trending upward across an assignment"
      >
        <defs>
          <linearGradient id="ds-spark-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#ds-spark-fill)" />
        <path
          d={path}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          pathLength={1}
          className="ds-draw is-revealed"
        />
      </svg>

      <div className="mt-auto">
        <p className="text-[10px] text-muted-foreground">Tasks completed</p>
        <p className="text-lg font-semibold leading-tight tracking-tight tabular-nums text-foreground">
          88%
          <span className="ml-1 text-[10px] font-medium text-muted-foreground">sample</span>
        </p>
      </div>
    </div>
  );
}

/* ── 3. Kanban board — the board view in miniature ────────────────────────── */

export function BoardPreview() {
  const columns = [
    { name: "Not Started", dot: "bg-muted-foreground", cards: 2 },
    { name: "In Progress", dot: "bg-chart-2", cards: 3 },
    { name: "Done", dot: "bg-chart-1", cards: 2 },
  ];

  return (
    <div className="grid grid-cols-3 gap-2" aria-hidden="true">
      {columns.map((col) => (
        <div key={col.name} className="rounded-xl bg-background/80 p-2">
          <div className="mb-2 flex items-center gap-1.5">
            <StatusDot className={col.dot} />
            <span className="truncate text-[9px] font-semibold text-foreground">
              {col.name}
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            {Array.from({ length: col.cards }).map((_, i) => (
              <div
                key={i}
                className="rounded-lg border border-border/60 bg-card px-2 py-1.5"
              >
                <div className="h-1 w-3/4 rounded-full bg-foreground/15" />
                <div className="mt-1 h-1 w-1/2 rounded-full bg-foreground/10" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── 4. Roles — the real permission model ─────────────────────────────────── */

export function RolesDiagram() {
  const roles = [
    { name: "Admin", detail: "Full workspace control", icon: ShieldCheck },
    { name: "Sub-Admin", detail: "Full control of their org", icon: ShieldCheck },
    { name: "Manager", detail: "Runs assigned assignments", icon: FolderKanban },
    { name: "Member", detail: "Sees their own tasks", icon: UserRound },
  ];

  return (
    <div className="flex flex-col gap-2">
      {roles.map(({ name, detail, icon: Icon }, i) => (
        <div
          key={name}
          className={cn(
            "flex items-center gap-2.5 rounded-xl border px-3 py-2.5",
            i === 0
              ? "border-primary/25 bg-primary/[0.06]"
              : "border-border/70 bg-background",
          )}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
            <Icon className="size-3.5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold text-foreground">{name}</span>
            <span className="block truncate text-[10px] text-muted-foreground">{detail}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/* ── 5. Hierarchy map — Organization → Folder → Assignment → Task ─────────── */

export function HierarchyMap() {
  const levels = ["Organization", "Folder", "Assignment", "Sub-Assignment", "Category", "Task"];

  return (
    <div className="flex flex-col gap-1.5">
      {levels.map((level, i) => (
        <div
          key={level}
          className="flex items-center gap-2"
          style={{ paddingLeft: `${i * 12}px` }}
        >
          {i > 0 && (
            <span
              aria-hidden="true"
              className="h-3 w-3 shrink-0 rounded-bl-[6px] border-b border-l border-border"
            />
          )}
          <span
            className={cn(
              "truncate rounded-lg border px-2.5 py-1.5 text-[10px] font-medium",
              i === levels.length - 1
                ? "border-primary/25 bg-primary/[0.06] text-primary"
                : "border-border/70 bg-background text-foreground",
            )}
          >
            {level}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ── 6. Deadline tiles — overdue / due tracking ───────────────────────────── */

export function DeadlineTiles() {
  const items = [
    { label: "Due today", value: "4", tone: "text-chart-2" },
    { label: "This week", value: "11", tone: "text-foreground" },
    { label: "Overdue", value: "2", tone: "text-destructive" },
  ];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <CalendarClock className="size-3.5 text-primary" aria-hidden="true" />
        <span className="text-[11px] font-semibold text-foreground">Deadlines</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {items.map((it) => (
          <div
            key={it.label}
            className="rounded-xl border border-border/70 bg-background px-2 py-2 text-center"
          >
            <p className={cn("text-base font-semibold tabular-nums leading-tight", it.tone)}>
              {it.value}
            </p>
            <p className="truncate text-[9px] text-muted-foreground">{it.label}</p>
          </div>
        ))}
      </div>
      <p className="text-[9px] text-muted-foreground">Sample figures</p>
    </div>
  );
}

/* ── 7. Import flow — CSV / XLSX import, a real feature ───────────────────── */

export function ImportFlow() {
  const steps = ["Upload CSV", "Map columns", "Review", "Imported"];

  return (
    <div className="flex flex-col gap-2">
      {steps.map((step, i) => {
        const done = i < steps.length - 1;
        return (
          <div key={step} className="flex items-center gap-2.5">
            <span
              className={cn(
                "flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold",
                done
                  ? "bg-primary text-primary-foreground"
                  : "border border-primary/30 bg-primary/[0.08] text-primary",
              )}
            >
              {done ? <CheckCircle2 className="size-3" aria-hidden="true" /> : i + 1}
            </span>
            <span className="truncate text-[11px] font-medium text-foreground">{step}</span>
            {i < steps.length - 1 && (
              <span aria-hidden="true" className="ml-auto h-px w-6 bg-border" />
            )}
          </div>
        );
      })}
    </div>
  );
}
