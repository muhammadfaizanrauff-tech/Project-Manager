import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  CalendarSync,
  FileSpreadsheet,
  FolderTree,
  LayoutGrid,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import {
  CompletionChart,
  DeadlineTiles,
  HierarchyMap,
  ImportFlow,
  RolesDiagram,
  TaskListPreview,
} from "@/components/graphics/product-previews";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import { Reveal } from "@/components/motion/reveal";
import { Button } from "@/components/ui/button";

/**
 * Public landing page — the DESIGN.md §5.1 composition, carrying this product's
 * own content: sage canvas → white shell → hero bento → split → features →
 * walkthrough → FAQ → forest footer.
 *
 * What is deliberately absent, per DESIGN.md §2.1 and §13: no invented metrics,
 * no testimonials, no customer logos, no user counts, no compliance claims and
 * no placeholder links. Every figure shown inside an illustration is labelled
 * as a sample, and every claim below describes behaviour the app actually has.
 */

const FEATURES = [
  {
    icon: LayoutGrid,
    title: "Table, board and dashboards",
    description:
      "The same tasks as a spreadsheet style table, a drag and drop Kanban board, or live analytics, per assignment and across the workspace.",
    visual: <TaskListPreview />,
  },
  {
    icon: ShieldCheck,
    title: "Permissions in the database",
    description:
      "Admin, Sub-Admin, Manager and Member roles enforced by row level security in Postgres, so access rules hold even outside the interface.",
    visual: <RolesDiagram />,
  },
  {
    icon: FolderTree,
    title: "Organised the way you work",
    description:
      "Organisations, folders, assignments, sub-assignments and categories. Filing an assignment somewhere new never quietly changes who can open it.",
    visual: <HierarchyMap />,
  },
  {
    icon: FileSpreadsheet,
    title: "Import what you already have",
    description:
      "Bring tasks in from CSV or Excel. Each import is tracked as a batch you can filter to, or reverse, without touching anything else.",
    visual: <ImportFlow />,
  },
  {
    icon: CalendarSync,
    title: "Deadlines and recurring work",
    description:
      "Due dates, overdue tracking and recurring tasks that recreate themselves the moment the current one is marked done.",
    visual: <DeadlineTiles />,
  },
  {
    icon: Sparkles,
    title: "Everyone stays current",
    description:
      "Edits sync live to everyone viewing the same assignment, with notifications and a per user audit trail of what changed.",
    visual: <CompletionChart />,
  },
];

const FAQS = [
  {
    q: "Can people sign themselves up?",
    a: "No. Accounts are provisioned by an Admin or a Manager from Settings → Users. There is no public registration, which keeps the workspace limited to people you have added.",
  },
  {
    q: "What can each role actually see?",
    a: "An Admin sees everything. A Sub-Admin sees everything within the organisations they belong to. A Manager or Member sees every assignment in their organisation as a locked card, but only opens the ones they have been assigned to. Organisation membership controls who appears in people pickers; it does not by itself grant access to any assignment.",
  },
  {
    q: "Are the statuses fixed?",
    a: "No. Statuses are configurable per workspace from Settings → Statuses, and the board groups itself by whatever you define there.",
  },
  {
    q: "Can I get my data back out?",
    a: "Yes. Any assignment exports to CSV, Excel, JSON or PDF, and the same import pipeline brings data back in.",
  },
  {
    q: "What happens to a task when it recurs?",
    a: "Marking a recurring task done automatically creates the next occurrence with the dates rolled forward, so the original stays as a completed record.",
  },
];

export default function Home() {
  return (
    <div className="ds-canvas flex flex-1 flex-col py-[var(--ds-outer-gutter)]">
      <div
        className="ds-shell flex w-full flex-1 flex-col"
        style={{ width: "calc(100% - 2 * var(--ds-outer-gutter))" }}
      >
        <SiteNav />

        <main className="flex flex-1 flex-col">
          {/* ── Hero ───────────────────────────────────────────────────── */}
          <section className="ds-content pt-10 sm:pt-16 lg:pt-24">
            <div className="flex flex-col items-center text-center">
              <span className="ds-eyebrow inline-flex items-center gap-1.5 rounded-full bg-secondary px-3.5 py-1.5 text-secondary-foreground">
                <Sparkles className="size-3.5" aria-hidden="true" />
                Real time project &amp; task management
              </span>

              {/* No entrance animation on the H1 — DESIGN.md §9.3 keeps it
                  paintable at first frame for LCP. */}
              <h1 className="ds-hero-title mt-6 max-w-[1050px] text-foreground">
                Run every project, task and teammate from one place.
              </h1>

              <p className="ds-body mt-6 max-w-[560px] text-pretty">
                Assignments, categories, tasks, comments and dashboards, synced
                live across your team, with permissions enforced all the way
                down to the database.
              </p>

              <div className="mt-8">
                <Button
                  size="lg"
                  className="h-13 rounded-full px-7 text-[15px] font-semibold shadow-glow [&_svg]:transition-transform hover:[&_svg]:translate-x-0.5"
                  nativeButton={false}
                  render={<Link href="/login" />}
                >
                  Sign in to your workspace
                  <ArrowRight className="size-4" />
                </Button>
              </div>
            </div>

            {/* ── Hero bento (1:2:1) ────────────────────────────────────
                DOM order is main → left → right so the statement card leads
                for keyboard and screen-reader users; grid areas place it in
                the middle on desktop (DESIGN.md §6.3). */}
            <div className="ds-bento mt-14 sm:mt-16">
              <Reveal
                index={0}
                className="ds-bento-main ds-gradient-hero on-dark relative flex min-h-[320px] flex-col justify-between overflow-hidden rounded-[var(--ds-radius-xl)] p-7 text-white sm:p-9"
              >
                {/* Decorative drift lives on its own layer so it never moves
                    the text sitting above it. */}
                <span
                  aria-hidden="true"
                  className="ds-drift pointer-events-none absolute inset-0 opacity-70"
                  style={{ background: "var(--ds-gradient-hero)" }}
                />

                <span className="relative ds-eyebrow inline-flex w-fit items-center rounded-full bg-white/15 px-3 py-1.5 text-white">
                  One workspace
                </span>

                <div className="relative mt-8">
                  <h2 className="text-[clamp(24px,2.4vw,34px)] font-semibold leading-[1.2] tracking-[-0.03em] text-white">
                    From a scattered spreadsheet to a board your whole team
                    trusts.
                  </h2>
                  <p className="mt-3 max-w-md text-[15px] leading-relaxed text-white/70">
                    Import what you have today, then keep everything in table,
                    board and dashboard views that stay in step automatically.
                  </p>
                </div>
              </Reveal>

              <Reveal
                index={1}
                className="ds-bento-left rounded-[var(--ds-radius-xl)] border border-border/60 bg-card p-5 ds-shadow-xs"
              >
                <TaskListPreview />
              </Reveal>

              <Reveal
                index={2}
                className="ds-bento-right rounded-[var(--ds-radius-xl)] border border-border/60 bg-card p-5 ds-shadow-xs"
              >
                <CompletionChart />
              </Reveal>
            </div>

            <div className="mt-6 flex justify-end">
              <a
                href="#about"
                className="inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground"
              >
                See how it fits together
                <ArrowDown className="size-4" aria-hidden="true" />
              </a>
            </div>
          </section>

          {/* ── About / value split ────────────────────────────────────── */}
          <section id="about" className="ds-content scroll-mt-8 pt-20 sm:pt-28">
            <div className="ds-split items-stretch">
              <Reveal className="flex flex-col justify-center rounded-[var(--ds-radius-xl)] bg-card p-7 sm:p-10">
                <span className="ds-eyebrow w-fit rounded-full bg-secondary px-3 py-1.5 text-secondary-foreground">
                  Why it holds up
                </span>
                <h2 className="ds-split-title mt-5 text-foreground">
                  Access rules that survive contact with reality.
                </h2>
                <p className="ds-body mt-5">
                  Most tools hide a button and call it a permission. Here, every
                  rule is a row level security policy in Postgres, so what a
                  person can open is decided by the database, not by whichever
                  screen they happened to load.
                </p>
                <p className="ds-body mt-4">
                  A freshly created project is visible to its creator alone.
                  Managers see the projects they are actually assigned to.
                  Nothing is shared workspace wide by accident.
                </p>
              </Reveal>

              <Reveal
                index={1}
                className="ds-gradient-soft relative flex min-h-[380px] items-center justify-center overflow-hidden rounded-[var(--ds-radius-xl)] p-8 sm:min-h-[460px]"
              >
                <div className="w-full max-w-xs rounded-[var(--ds-radius-md)] border border-border/60 bg-card p-5 ds-shadow-sm">
                  <RolesDiagram />
                </div>

                {/* Two small, genuine-looking status tiles — kept to the edges
                    so they never cover the subject (DESIGN.md §6.4). */}
                <div
                  aria-hidden="true"
                  className="ds-float is-revealed absolute left-5 top-7 hidden rounded-xl border border-border/60 bg-card px-3 py-2 ds-shadow-float sm:block"
                >
                  <p className="text-[10px] font-semibold text-foreground">Assignment created</p>
                  <p className="text-[10px] text-muted-foreground">Visible to creator only</p>
                </div>

                <div
                  aria-hidden="true"
                  className="ds-float is-revealed absolute bottom-7 right-5 hidden rounded-xl border border-border/60 bg-card px-3 py-2 ds-shadow-float sm:block"
                  style={{ "--ds-stagger": "220ms" } as React.CSSProperties}
                >
                  <p className="text-[10px] font-semibold text-foreground">Manager added</p>
                  <p className="text-[10px] text-muted-foreground">Access granted</p>
                </div>
              </Reveal>
            </div>
          </section>

          {/* ── Features ───────────────────────────────────────────────── */}
          <section id="features" className="ds-content scroll-mt-8 pt-20 sm:pt-28">
            <div className="flex flex-col items-center text-center">
              <span className="ds-eyebrow rounded-full bg-secondary px-3 py-1.5 text-secondary-foreground">
                Features
              </span>
              <h2 className="ds-section-title mt-5 max-w-3xl text-foreground">
                Built for the way project work actually moves.
              </h2>
              <p className="ds-body mt-5 max-w-[600px] text-center">
                Every view, import and permission in one system, so nothing has
                to be reconciled by hand later.
              </p>
            </div>

            <div className="ds-features mt-12 sm:mt-14">
              {FEATURES.map(({ icon: Icon, title, description, visual }, i) => (
                <Reveal
                  key={title}
                  index={i}
                  className="flex flex-col rounded-[var(--ds-radius-xl)] bg-secondary/60 p-5 sm:p-6"
                >
                  {/* Fixed visual area so all six cards share one rhythm —
                      DESIGN.md §6.5 asks for a consistent illustration band
                      and equal row heights where practical. */}
                  <div className="flex min-h-[196px] flex-col justify-center rounded-[var(--ds-radius-md)] border border-border/50 bg-card p-4">
                    {visual}
                  </div>

                  <div className="mt-5 flex-1">
                    <div className="flex items-center gap-2">
                      <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                      <h3 className="text-[19px] font-semibold tracking-[-0.025em] text-foreground">
                        {title}
                      </h3>
                    </div>
                    <p className="mt-2.5 text-[15px] leading-relaxed text-muted-foreground">
                      {description}
                    </p>
                  </div>
                </Reveal>
              ))}
            </div>
          </section>

          {/* ── How it works ───────────────────────────────────────────── */}
          <section id="how-it-works" className="ds-content scroll-mt-8 pt-20 sm:pt-28">
            <div className="flex flex-col items-center text-center">
              <span className="ds-eyebrow rounded-full bg-secondary px-3 py-1.5 text-secondary-foreground">
                How it works
              </span>
              <h2 className="ds-section-title mt-5 max-w-3xl text-foreground">
                Four steps from scattered to shipped.
              </h2>
            </div>

            <div className="mt-12 sm:mt-14">
              <HowItWorks />
            </div>
          </section>

          {/* ── FAQ ────────────────────────────────────────────────────── */}
          <section id="faq" className="ds-content scroll-mt-8 pb-20 pt-20 sm:pb-28 sm:pt-28">
            <div className="flex flex-col items-center text-center">
              <span className="ds-eyebrow rounded-full bg-secondary px-3 py-1.5 text-secondary-foreground">
                FAQ
              </span>
              <h2 className="ds-section-title mt-5 text-foreground">
                Questions worth asking first.
              </h2>
            </div>

            {/* Native disclosure elements: keyboard-operable, collapsed content
                unreachable by Tab, and working with JS disabled. */}
            <div className="mx-auto mt-12 flex max-w-[1000px] flex-col gap-2.5">
              {FAQS.map(({ q, a }, i) => (
                <details
                  key={q}
                  className="group rounded-2xl bg-secondary/60 px-5 py-4 transition-colors open:bg-secondary sm:px-6"
                  {...(i === 0 ? { open: true } : {})}
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-semibold tracking-tight text-foreground marker:hidden [&::-webkit-details-marker]:hidden">
                    {q}
                    <span
                      aria-hidden="true"
                      className="relative flex size-6 shrink-0 items-center justify-center rounded-full bg-background text-primary transition-transform duration-300 group-open:rotate-45"
                    >
                      <span className="absolute h-px w-3 bg-current" />
                      <span className="absolute h-3 w-px bg-current" />
                    </span>
                  </summary>
                  <p className="mt-3 max-w-[70ch] text-[15px] leading-[1.65] text-muted-foreground">
                    {a}
                  </p>
                </details>
              ))}
            </div>
          </section>
        </main>

        <LandingFooter />
      </div>
    </div>
  );
}
