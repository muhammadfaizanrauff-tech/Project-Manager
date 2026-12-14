"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, FolderKanban, LayoutDashboard, Settings as SettingsIcon } from "lucide-react";

function isActive(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname.startsWith(href);
}

export function MobileBottomNav({ unreadCount }: { unreadCount: number }) {
  const pathname = usePathname();

  const links = [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/projects", label: "Assignments", icon: FolderKanban },
    { href: "/notifications", label: "Alerts", icon: Bell, badge: unreadCount },
    { href: "/settings", label: "Settings", icon: SettingsIcon },
  ];

  return (
    <nav className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-50 flex items-center justify-around border-t bg-background/95 backdrop-blur-sm sm:hidden">
      {links.map((link) => {
        const active = isActive(pathname, link.href);
        const Icon = link.icon;
        return (
          <Link
            key={link.href}
            href={link.href}
            className={`relative flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2.5 text-[10px] font-medium transition-colors ${
              active ? "text-primary" : "text-muted-foreground"
            }`}
          >
            <span className="relative">
              <Icon className="size-5" />
              {(link.badge ?? 0) > 0 && (
                <span className="absolute -right-1.5 -top-1 flex size-3.5 items-center justify-center rounded-full bg-primary text-[8px] font-bold text-primary-foreground">
                  {link.badge! > 9 ? "9+" : link.badge}
                </span>
              )}
            </span>
            <span className="truncate">{link.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
