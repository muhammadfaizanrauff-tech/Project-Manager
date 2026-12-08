import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";

/**
 * The forest closing section (DESIGN.md §6.8).
 *
 * Two deliberate omissions, both required by the spec:
 *
 * - **No newsletter form.** §6.8: "Do not automatically add newsletter signup
 *   if the system does not support it." This product has no mailing list, so
 *   the right-hand slot carries the real call to action instead of a dead
 *   input that would post nowhere.
 * - **No social row and no invented legal text.** §6.8 again: remove empty
 *   links rather than ship `#` placeholders, and don't fabricate registration
 *   or compliance copy. Every link below goes somewhere real.
 *
 * `.on-dark` flips the global focus ring to white so it stays visible against
 * the forest background.
 */
export function LandingFooter() {
  const groups = [
    {
      title: "Product",
      links: [
        { href: "#features", label: "Features" },
        { href: "#how-it-works", label: "How it works" },
        { href: "#faq", label: "FAQ" },
      ],
    },
    {
      title: "Workspace",
      links: [
        { href: "/login", label: "Sign in" },
        { href: "/handbook", label: "Handbook" },
      ],
    },
  ];

  return (
    <footer className="ds-content pb-6 pt-4 sm:pb-10">
      <div className="ds-gradient-footer on-dark overflow-hidden rounded-[var(--ds-radius-2xl)] px-6 py-10 text-white sm:px-12 sm:py-14">
        {/* Top band — headline + real CTA */}
        <div className="flex flex-col gap-8 border-b border-white/15 pb-10 lg:flex-row lg:items-center lg:justify-between lg:gap-12">
          <h2 className="ds-split-title max-w-xl text-white">
            Everything your team is working on, in one place.
          </h2>

          <div className="shrink-0">
            <Button
              size="lg"
              className="h-13 rounded-full bg-white px-7 text-[15px] font-semibold text-forest hover:bg-white/90 [&_svg]:transition-transform hover:[&_svg]:translate-x-0.5"
              nativeButton={false}
              render={<Link href="/login" />}
            >
              Sign in to your workspace
              <ArrowRight className="size-4" />
            </Button>
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-white/60">
              Accounts are provisioned by your Admin. There is no public sign up.
            </p>
          </div>
        </div>

        {/* Middle band */}
        <div className="grid gap-8 py-10 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <div className="[&_span]:text-white">
              <Logo variant="white" />
            </div>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/60">
              Real time project and task management, with permissions enforced in
              the database rather than only in the interface.
            </p>
          </div>

          {groups.map((group) => (
            <nav key={group.title} aria-label={group.title}>
              <h3 className="text-[13px] font-semibold uppercase tracking-wide text-white/50">
                {group.title}
              </h3>
              <ul className="mt-4 flex flex-col gap-2.5">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="rounded text-sm text-white/75 transition-colors hover:text-white"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        {/* Bottom band */}
        <div className="flex flex-col gap-3 border-t border-white/15 pt-6 text-sm text-white/55 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Project Manager</p>
          <p>
            Created by Faizan Rauf ·{" "}
            <a
              href="mailto:muhammadfaizanrauff@gmail.com"
              className="transition-colors hover:text-white"
            >
              muhammadfaizanrauff@gmail.com
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
