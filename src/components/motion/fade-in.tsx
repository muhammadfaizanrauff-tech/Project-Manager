import { cn } from "@/lib/utils";

/**
 * A one-time entrance fade.
 *
 * This used to be a `motion.div` with `initial={{ opacity: 0 }}`, which put
 * `opacity: 0` inline into the server-rendered HTML: the hero headline, every
 * page title and the dashboard cards were invisible until the JS bundle
 * hydrated. That costs LCP and hides real content from anyone whose JS fails.
 *
 * It is now a plain CSS animation on a plain element — no `"use client"`, no
 * hydration, no runtime. Three things follow from that:
 *
 * - It can render inside Server Components without shipping any JS (it is used
 *   on 11 pages, so that is 11 fewer client boundaries).
 * - The keyframe starts at `opacity: .15`, not 0, per DESIGN.md §9.4 — content
 *   is legible even mid-animation.
 * - If animations never run, `animation-fill-mode` never applies and the
 *   element simply sits at its natural, fully visible state.
 *
 * The props are unchanged (`delay` in seconds, `y` in px) so all existing call
 * sites keep working.
 */
export function FadeIn({
  delay = 0,
  y = 8,
  className,
  children,
  style,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { delay?: number; y?: number }) {
  return (
    <div
      className={cn("ds-fade-in", className)}
      style={
        {
          "--ds-fade-delay": `${delay}s`,
          "--ds-fade-y": `${y}px`,
          ...style,
        } as React.CSSProperties
      }
      {...props}
    >
      {children}
    </div>
  );
}
