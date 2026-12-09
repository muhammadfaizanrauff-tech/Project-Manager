"use client";

import { useRef, useState } from "react";

import {
  BoardPreview,
  HierarchyMap,
  ImportFlow,
  TaskListPreview,
} from "@/components/graphics/product-previews";
import { cn } from "@/lib/utils";

/**
 * The "how it works" walkthrough (DESIGN.md §6.6).
 *
 * Implemented as a real vertical tablist, not a div soup: `role="tablist"` with
 * roving `tabIndex`, arrow/Home/End keys, `aria-selected` and `aria-controls`
 * wired to the panel. DESIGN.md asks to "choose one pattern and implement it
 * fully" — this is the tabs pattern, complete.
 *
 * Selection is manual only. There is no auto-advance: §6.6 permits it solely
 * for decorative marketing carousels and requires a visible pause control if
 * used, and an onboarding explanation that moves under the reader is worse than
 * one that waits. The panel area is height-reserved so switching never jumps
 * the page.
 */

const STEPS = [
  {
    id: "organize",
    title: "Organise the work",
    body: "Group assignments into folders under your organisation, then break each assignment into sub-assignments and categories. The hierarchy is filing, not permission, so moving an assignment never changes who can open it.",
    visual: <HierarchyMap />,
  },
  {
    id: "track",
    title: "Track it your way",
    body: "The same tasks in a spreadsheet style table or a drag and drop board. Statuses are yours to configure, so the board matches how your team actually works.",
    visual: <TaskListPreview />,
  },
  {
    id: "import",
    title: "Bring existing work in",
    body: "Import tasks from CSV or Excel. Every import is recorded as a batch, so you can filter to exactly what came in, or undo a bad import without touching anything else.",
    visual: <ImportFlow />,
  },
  {
    id: "ship",
    title: "Move it to done",
    body: "Checklists, links, comments and time tracking live on each task. Recurring work recreates itself the moment it is marked done.",
    visual: <BoardPreview />,
  },
] as const;

export function HowItWorks() {
  const [active, setActive] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: React.KeyboardEvent) {
    const last = STEPS.length - 1;
    let next: number | null = null;

    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = active === last ? 0 : active + 1;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = active === 0 ? last : active - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;

    if (next === null) return;
    e.preventDefault();
    setActive(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="ds-split items-stretch">
      {/* Steps */}
      <div className="rounded-[var(--ds-radius-xl)] bg-card p-6 ds-shadow-xs sm:p-8">
        <div
          role="tablist"
          aria-orientation="vertical"
          aria-label="How Project Manager works"
          onKeyDown={onKeyDown}
          className="flex flex-col gap-1"
        >
          {STEPS.map((step, i) => {
            const selected = i === active;
            return (
              <button
                key={step.id}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`step-tab-${step.id}`}
                aria-selected={selected}
                aria-controls={`step-panel-${step.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActive(i)}
                className={cn(
                  "group rounded-2xl px-4 py-4 text-left transition-colors",
                  selected ? "bg-secondary" : "hover:bg-secondary/50",
                )}
              >
                <span className="flex items-center gap-3">
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors",
                      selected
                        ? "bg-primary text-primary-foreground"
                        : "bg-background text-muted-foreground",
                    )}
                  >
                    {i + 1}
                  </span>
                  <span
                    className={cn(
                      "text-[17px] font-semibold tracking-tight",
                      selected ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {step.title}
                  </span>
                </span>

                {/* Only the active step carries its description, so the list
                    stays scannable; the text is in the DOM either way. */}
                <span
                  className={cn(
                    "grid transition-[grid-template-rows] duration-300 ease-out",
                    selected ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
                  )}
                >
                  <span className="overflow-hidden">
                    <span className="block pl-10 pr-2 pt-2 text-sm leading-relaxed text-muted-foreground">
                      {step.body}
                    </span>
                  </span>
                </span>

                {selected && (
                  <span
                    aria-hidden="true"
                    className="mt-3 ml-10 block h-0.5 overflow-hidden rounded-full bg-border"
                  >
                    <span className="block h-full w-full origin-left rounded-full bg-primary" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Synchronised visual. Min-height reserves the area so the page does not
          jump between steps of different sizes. */}
      <div className="ds-gradient-soft flex min-h-[320px] items-center justify-center rounded-[var(--ds-radius-xl)] p-6 sm:min-h-[420px] sm:p-10">
        {STEPS.map((step, i) => (
          <div
            key={step.id}
            role="tabpanel"
            id={`step-panel-${step.id}`}
            aria-labelledby={`step-tab-${step.id}`}
            hidden={i !== active}
            className="w-full max-w-sm"
          >
            <div className="rounded-[var(--ds-radius-md)] border border-border/60 bg-card p-4 ds-shadow-sm">
              {step.visual}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
