import type { Status, TaskRecord } from "@/lib/tasks";

const COLORS = {
  done: "#448361",
  progress: "#9b9b9b",
  blocked: "#e03e3e",
};

// Plain SVG, not recharts — this renders once per category on the default
// Table view, so pulling in the whole charting library just for a 40px ring
// was the single heaviest thing on the page most people land on.
export function CategoryDonut({
  tasks,
  statuses,
  size = 40,
}: {
  tasks: TaskRecord[];
  statuses: Status[];
  size?: number;
}) {
  const total = tasks.length;

  if (total === 0) {
    return (
      <div
        className="flex shrink-0 items-center justify-center rounded-full border border-dashed text-[9px] text-muted-foreground"
        style={{ width: size, height: size }}
      >
       ,
      </div>
    );
  }

  const statusById = new Map(statuses.map((s) => [s.id, s]));
  let done = 0;
  let blocked = 0;
  for (const task of tasks) {
    const label = task.status_id ? statusById.get(task.status_id)?.label : undefined;
    if (label === "Done") done += 1;
    else if (!label || label === "Not Started") blocked += 1;
  }
  const progress = total - done - blocked;
  const percent = Math.round((done / total) * 100);

  const segments = [
    { key: "done", value: done, color: COLORS.done },
    { key: "progress", value: progress, color: COLORS.progress },
    { key: "blocked", value: blocked, color: COLORS.blocked },
  ].filter((d) => d.value > 0);

  const radius = size * 0.41;
  const circumference = 2 * Math.PI * radius;
  const strokeWidth = size * 0.18;
  let offset = 0;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        {segments.map((seg) => {
          const length = (seg.value / total) * circumference;
          const dashoffset = -offset;
          offset += length;
          return (
            <circle
              key={seg.key}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={strokeWidth}
              strokeDasharray={`${length} ${circumference - length}`}
              strokeDashoffset={dashoffset}
            />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <span className="text-[9px] font-semibold text-foreground">{percent}%</span>
      </div>
    </div>
  );
}
