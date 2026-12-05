/**
 * The empty-state illustration shown when a surface has no rows yet
 * (dashboard empty, projects empty, …).
 *
 * Previously built from indigo/pink/teal gradients left over from the Notion
 * theme. Repainted to the brand palette per DESIGN.md §3 — the gradients are
 * now derived from brand/brand-deep/forest only, so it reads as part of the
 * teal product rather than as a decorative sticker from another system.
 *
 * The SVG is purely decorative; a visible "No rows yet" heading always sits
 * alongside it in the calling view. `currentColor` picks up the local ink so
 * the ground shadow follows the surface it sits on.
 */
export function EmptyIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 160"
      fill="none"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        {/* Deep teal → brand teal, the stack behind the "card" motif. */}
        <linearGradient id="ei-card" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--brand)" />
          <stop offset="100%" stopColor="var(--brand-deep)" />
        </linearGradient>
        {/* Forest → deep teal, for the status mark in the corner. */}
        <linearGradient id="ei-chip" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--forest)" />
          <stop offset="100%" stopColor="var(--brand-deep)" />
        </linearGradient>
      </defs>

      {/* Ground shadow — picks up the local ink colour. */}
      <ellipse cx="100" cy="140" rx="70" ry="8" fill="currentColor" opacity="0.06" />

      {/* A stacked pair of cards: the tinted shadow behind, the solid card in front. */}
      <rect x="55" y="40" width="90" height="70" rx="12" fill="url(#ei-card)" opacity="0.18" />
      <rect x="70" y="55" width="90" height="70" rx="12" fill="url(#ei-card)" />

      {/* Three list rows inside the card — the task-list motif in miniature. */}
      <circle cx="90" cy="75" r="5" fill="white" opacity="0.95" />
      <rect x="102" y="71" width="40" height="8" rx="4" fill="white" opacity="0.75" />
      <circle cx="90" cy="95" r="5" fill="white" opacity="0.95" />
      <rect x="102" y="91" width="30" height="8" rx="4" fill="white" opacity="0.6" />
      <circle cx="90" cy="115" r="5" fill="white" opacity="0.95" />
      <rect x="102" y="111" width="35" height="8" rx="4" fill="white" opacity="0.45" />

      {/* A checkmark chip to the upper-left, tiny accent dots to the right. */}
      <circle cx="45" cy="45" r="14" fill="url(#ei-chip)" />
      <path
        d="M39 45l4 4 8-8"
        stroke="white"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      <circle cx="158" cy="40" r="10" fill="var(--brand)" opacity="0.85" />
      <circle cx="168" cy="95" r="6" fill="var(--brand-deep)" opacity="0.7" />
    </svg>
  );
}
