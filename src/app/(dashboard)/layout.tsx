import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { logoutAction } from "@/app/login/actions";
import { SidebarNavLink } from "@/components/SidebarNavLink";

const NAV_ITEMS = [
  { href: "/", label: "Events" },
  { href: "/dead", label: "Dead letters" },
  { href: "/sources", label: "Sources" },
] as const;

function StaticNavFallback() {
  return (
    <div className="space-y-0.5">
      {NAV_ITEMS.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className="block rounded px-2.5 py-1.5 text-sm text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800/60"
        >
          {item.label}
        </Link>
      ))}
    </div>
  );
}

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <aside className="flex w-48 shrink-0 flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <span className="font-mono text-sm font-semibold">hookrelay</span>
        </div>

        <nav
          aria-label="Primary"
          className="flex flex-1 flex-col justify-between p-2"
        >
          <Suspense fallback={<StaticNavFallback />}>
            <div className="space-y-0.5">
              {NAV_ITEMS.map((item) => (
                <SidebarNavLink
                  key={item.href}
                  href={item.href}
                  label={item.label}
                />
              ))}
            </div>
          </Suspense>

          <div className="border-t border-zinc-200 pt-2 dark:border-zinc-800">
            <form action={logoutAction}>
              <button
                type="submit"
                className="w-full rounded px-2.5 py-1.5 text-left text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100"
              >
                Sign out
              </button>
            </form>
          </div>
        </nav>
      </aside>

      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
