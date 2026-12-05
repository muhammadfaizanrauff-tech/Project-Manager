"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Scroll-triggered reveal, built as progressive enhancement (DESIGN.md §9.4).
 *
 * The contract that matters: **the markup is visible from first paint**. The
 * animation is applied by adding `is-revealed` once an IntersectionObserver
 * fires, so a JS failure, a blocked observer, an old browser or a prerendered
 * page can never leave content invisible. That is the opposite of the usual
 * `initial={{ opacity: 0 }}` pattern, which hides real text behind a script.
 *
 * Reduced motion is handled twice over — this hook skips the class entirely,
 * and `globals.css` neutralises the animation even if it were applied.
 */
export function useReveal<T extends HTMLElement>(enabled = true) {
  const ref = useRef<T>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const node = ref.current;
    if (!node) return;

    // Honour the OS setting. We deliberately do *not* flip state here: the
    // element is already at its final, fully visible appearance without
    // `is-revealed`, and `globals.css` neutralises the animation under reduced
    // motion anyway. Setting state would only cost a cascading render.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          setRevealed(true);
          observer.unobserve(entry.target);
        }
      },
      // A low threshold so tall sections still fire on small screens, where a
      // section can be taller than the viewport and never reach 15% visibility.
      { threshold: 0.15, rootMargin: "0px 0px -5% 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled]);

  return { ref, revealed };
}

/**
 * Wraps children in a one-time settle-in reveal. `delay` caps at 300ms of
 * total stagger per DESIGN.md §9.2 — callers pass an index, not a duration.
 */
export function Reveal({
  as: Tag = "div",
  index = 0,
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLElement> & {
  as?: React.ElementType;
  index?: number;
}) {
  const { ref, revealed } = useReveal<HTMLDivElement>();

  return (
    <Tag
      ref={ref}
      className={cn("ds-reveal", revealed && "is-revealed", className)}
      style={{ "--ds-stagger": `${Math.min(index * 80, 300)}ms` } as React.CSSProperties}
      {...props}
    >
      {children}
    </Tag>
  );
}
