"use client";

import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ErrorText, Loading, useAction } from "@/components/ui";
import { api } from "@/convex/_generated/api";

const tabs = [
  { href: "/app", label: "Browse" },
  { href: "/app/listings", label: "My listings" },
  { href: "/app/requests", label: "My requests" },
  { href: "/app/incoming", label: "Incoming requests" },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const ensure = useMutation(api.users.ensure);
  const { error, run } = useAction();

  // Creates the user on first visit, and keeps the name and email in step with Clerk.
  useEffect(() => {
    if (isAuthenticated) void run(() => ensure());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, ensure]);

  const shown = me?.role === "admin" ? [...tabs, { href: "/app/admin", label: "Admin" }] : tabs;
  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <header className="flex items-center justify-between">
        <Link href="/" className="text-lg font-semibold text-leaf">LendLoop</Link>
        <UserButton />
      </header>
      <nav aria-label="Main" className="mt-4 flex gap-1 overflow-x-auto border-b border-line">
        {shown.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={path === tab.href ? "page" : undefined}
            className="border-b-2 border-transparent px-3 py-3 text-sm whitespace-nowrap text-muted hover:text-ink aria-[current=page]:border-leaf aria-[current=page]:font-medium aria-[current=page]:text-ink"
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <main className="py-6">
        <ErrorText>{error}</ErrorText>
        {me ? children : !isLoading && !isAuthenticated ? (
          <ErrorText>Convex did not accept the session. Check the Clerk and Convex settings in the README.</ErrorText>
        ) : <Loading />}
      </main>
    </div>
  );
}
