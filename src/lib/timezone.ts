/**
 * Every organization has its own timezone (schema-v14.sql,
 * organizations.timezone), defaulting to Asia/Karachi. This is the one place
 * that turns a date and a timezone name into the text an email or the UI
 * actually shows, so every surface reads the same way.
 */

export const DEFAULT_TIMEZONE = "Asia/Karachi";

/** A short, curated list for the organization settings picker. Any valid IANA
 *  name still works even if it is not in this list, since the select also
 *  carries whatever value is already saved. */
export const COMMON_TIMEZONES: { value: string; label: string }[] = [
  { value: "Asia/Karachi", label: "Pakistan (Asia/Karachi)" },
  { value: "Asia/Dubai", label: "United Arab Emirates (Asia/Dubai)" },
  { value: "Asia/Kolkata", label: "India (Asia/Kolkata)" },
  { value: "Asia/Dhaka", label: "Bangladesh (Asia/Dhaka)" },
  { value: "Europe/London", label: "United Kingdom (Europe/London)" },
  { value: "Europe/Berlin", label: "Central Europe (Europe/Berlin)" },
  { value: "America/New_York", label: "US Eastern (America/New_York)" },
  { value: "America/Chicago", label: "US Central (America/Chicago)" },
  { value: "America/Denver", label: "US Mountain (America/Denver)" },
  { value: "America/Los_Angeles", label: "US Pacific (America/Los_Angeles)" },
  { value: "UTC", label: "Coordinated Universal Time (UTC)" },
];

/** A due_date (date) plus an optional due_time (time), read as wall clock
 *  time in the given timezone, returned as a real instant. A task with no
 *  due_time is treated as 5 PM local, the same default the task forms use. */
export function dueDateToInstant(
  dueDate: string,
  dueTime: string | null,
  timeZone: string,
): Date {
  const parts = (dueTime ?? "17:00:00").split(":");
  const normalizedTime = [parts[0], parts[1], parts[2]]
    .map((n) => String(Number(n) || 0).padStart(2, "0"))
    .join(":");

  // Find the UTC instant whose wall clock reading in timeZone matches the
  // requested date and time, by comparing against a formatter in that zone
  // and nudging the guess by the difference.
  const naiveUtcGuess = new Date(`${dueDate}T${normalizedTime}Z`);
  const offsetMinutes = tzOffsetMinutes(naiveUtcGuess, timeZone);
  const corrected = new Date(naiveUtcGuess.getTime() - offsetMinutes * 60_000);

  // One correction pass is enough for every real timezone (offsets do not
  // shift by more than a few minutes near a DST boundary within one pass),
  // but a second pass costs nothing and removes any boundary edge case.
  const offsetMinutes2 = tzOffsetMinutes(corrected, timeZone);
  return new Date(naiveUtcGuess.getTime() - offsetMinutes2 * 60_000);
}

function tzOffsetMinutes(date: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = Object.fromEntries(dtf.formatToParts(date).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return (asUtc - date.getTime()) / 60_000;
}

/** The hour of the day (0 to 23) right now, local to the given timezone. */
export function localHour(timeZone: string, at: Date = new Date()): number {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
  }).format(at);
  return Number(formatted);
}

/** Today's date, local to the given timezone, as YYYY-MM-DD. Used to tell
 *  whether a daily digest has already gone out today for an organization. */
export function localDateKey(timeZone: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(at);
}

/** A due date and time rendered for a human, in the organization's own
 *  timezone, e.g. "Dec 9, 2026, 5:00 PM". */
export function formatDueDate(
  dueDate: string,
  dueTime: string | null,
  timeZone: string,
): string {
  const instant = dueDateToInstant(dueDate, dueTime, timeZone);
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(instant);
}
