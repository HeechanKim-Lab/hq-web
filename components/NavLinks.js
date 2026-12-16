"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["/today", "Today"],
  ["/", "Board"],
  ["/sprint", "Sprint"],
  ["/calendar", "Calendar"],
  ["/roadmap", "Roadmap"],
];

export default function NavLinks() {
  const path = usePathname();
  return (
    <nav className="tabs" aria-label="Views">
      {TABS.map(([href, label]) => (
        <Link key={href} href={href} className={path === href ? "on" : ""} aria-current={path === href ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
