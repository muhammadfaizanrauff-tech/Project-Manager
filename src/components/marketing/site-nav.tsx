"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Menu } from "lucide-react";

import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/**
 * Public header — the three-zone layout from DESIGN.md §6.1: brand left,
 * compact nav pills centred, actions right.
 *
 * The links are in-page anchors to sections that actually exist on this page;
 * DESIGN.md §6.8 is explicit that empty `#` placeholders should be removed
 * rather than shipped, so there is no "Pricing" or "Customers" here — this
 * product has neither.
 *
 * Below `lg` the centre zone collapses into a drawer *before* it can collide
 * with the brand, rather than wrapping. The drawer is the app's existing Sheet
 * primitive, which already handles focus trapping, Escape and focus return.
 */

const LINKS = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#faq", label: "FAQ" },
];

export function SiteNav() {
  const [open, setOpen] = useState(false);

  return (
    <header className="ds-content grid grid-cols-[auto_1fr_auto] items-center gap-3 py-5 lg:grid-cols-[1fr_auto_1fr]">
      <Link
        href="/"
        className="flex min-w-0 items-center rounded-lg"
        aria-label="Project Manager — home"
      >
        <Logo />
      </Link>

      {/* Centre zone: pills, desktop only. */}
      <nav aria-label="Primary" className="hidden justify-center lg:flex">
        <ul className="flex items-center gap-1.5">
          {LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="inline-flex items-center rounded-full px-3.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-secondary-foreground"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="flex items-center justify-end gap-1.5">
        <ThemeToggle />

        <Button
          size="lg"
          className="hidden h-11 rounded-full px-5 shadow-glow sm:inline-flex [&_svg]:transition-transform hover:[&_svg]:translate-x-0.5"
          nativeButton={false}
          render={<Link href="/login" />}
        >
          Sign in
          <ArrowRight className="size-4" />
        </Button>

        {/* 44px touch target per DESIGN.md §6.1. */}
        <Button
          variant="ghost"
          size="icon-lg"
          className="size-11 lg:hidden"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
        >
          <Menu className="size-5" />
        </Button>
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="data-[side=right]:w-[18rem] data-[side=right]:max-w-[85vw] p-0"
        >
          <SheetHeader className="h-14 flex-row items-center border-b px-5 py-0">
            <SheetTitle>
              <Logo />
            </SheetTitle>
          </SheetHeader>

          <nav aria-label="Primary" className="flex flex-col gap-1 p-4">
            {LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
              >
                {link.label}
              </a>
            ))}

            <Button
              size="lg"
              className="mt-3 h-12 rounded-full"
              nativeButton={false}
              render={<Link href="/login" onClick={() => setOpen(false)} />}
            >
              Sign in
              <ArrowRight className="size-4" />
            </Button>
          </nav>
        </SheetContent>
      </Sheet>
    </header>
  );
}
