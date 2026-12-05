import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { LogoFull } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

/**
 * The shared frame for the signed-out pages (sign in, change password).
 *
 * Same visual language as the landing page — sage canvas, inset white shell,
 * mint accents — at a scale that suits a single focused form. DESIGN.md §5.1
 * treats spacious public pages and dense app screens as two modes of one
 * system; this sits between them, so it keeps the shell and the brand surface
 * but drops the marketing rhythm.
 */
export function AuthShell({
  caption,
  children,
}: {
  caption: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ds-canvas flex flex-1 flex-col py-[var(--ds-outer-gutter)]">
      <div
        className="ds-shell flex w-full flex-1 flex-col"
        style={{ width: "calc(100% - 2 * var(--ds-outer-gutter))" }}
      >
        <header className="flex items-center justify-between px-5 py-5 sm:px-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back
          </Link>
          <ThemeToggle />
        </header>

        <main className="flex flex-1 flex-col items-center justify-center px-5 pb-16 pt-4 sm:px-8">
          <div className="w-full max-w-[420px]">
            <div className="flex flex-col items-center text-center">
              <LogoFull width={148} />
              <p className="mt-3 text-[15px] text-muted-foreground">{caption}</p>
            </div>

            <div className="mt-7 rounded-[var(--ds-radius-lg)] border border-border/60 bg-card p-6 ds-shadow-sm sm:p-8">
              {children}
            </div>
          </div>
        </main>

        <footer className="pb-6 text-center text-xs text-muted-foreground">
          Created by Faizan Rauf
        </footer>
      </div>
    </div>
  );
}
