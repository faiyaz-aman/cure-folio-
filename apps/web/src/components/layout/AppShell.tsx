"use client";

import { Menu, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { BrandMark } from "./BrandMark";

export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  href?: Route;
  badgeCount?: number;
  hasWarningDot?: boolean;
  active?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface AppShellProps {
  breadcrumbLabel: string;
  navItems: NavItem[];
  utilityItems?: NavItem[];
  mobilePrimaryIds?: string[];
  headerRight?: ReactNode;
  children: ReactNode;
}

/**
 * Shared desktop/mobile clinic portal shell.
 * Uses Next.js <Link prefetch> for instant route transitions when `href` is set.
 */
export function AppShell({
  breadcrumbLabel,
  navItems,
  utilityItems = [],
  mobilePrimaryIds,
  headerRight,
  children,
}: AppShellProps) {
  const [moreOpen, setMoreOpen] = useState(false);

  const mobilePrimary = mobilePrimaryIds
    ? navItems.filter((item) => mobilePrimaryIds.includes(item.id)).slice(0, 3)
    : navItems.slice(0, 3);
  const mobileOverflow = [
    ...navItems.filter((item) => !mobilePrimary.some((p) => p.id === item.id)),
    ...utilityItems,
  ];

  const renderDesktopNavItem = (item: NavItem) => {
    const Icon = item.icon;
    const classes = cn(
      "flex w-full items-center justify-between rounded-[6px] px-2.5 py-2 text-left text-[13px] font-medium leading-[18px] transition-colors duration-150",
      item.disabled && "cursor-not-allowed opacity-55",
      item.active
        ? "bg-accent-mint text-on-accent-mint"
        : "text-on-surface-muted hover:bg-surface-muted hover:text-on-surface",
    );

    const inner = (
      <>
        <span className="inline-flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              "h-4 w-0.5 shrink-0 rounded-full",
              item.active ? "bg-primary" : "bg-transparent",
            )}
          />
          <Icon
            aria-hidden="true"
            className={cn(
              "h-4 w-4 shrink-0",
              item.active ? "text-primary" : "text-on-surface-muted",
            )}
          />
          <span className="truncate">{item.label}</span>
        </span>

        {typeof item.badgeCount === "number" && item.badgeCount > 0 && (
          <span className="tabular-nums inline-flex items-center justify-center rounded-full border border-warning-outline bg-warning-container px-2 py-0.5 text-[12px] font-semibold leading-4 text-on-warning-container">
            {item.badgeCount}
          </span>
        )}

        {item.hasWarningDot && !item.badgeCount && (
          <span
            aria-label="Attention required"
            className="h-2 w-2 shrink-0 rounded-full bg-warning"
          />
        )}
      </>
    );

    if (item.href && !item.disabled) {
      return (
        <Link
          key={item.id}
          href={item.href}
          prefetch
          aria-current={item.active ? "page" : undefined}
          className={classes}
        >
          {inner}
        </Link>
      );
    }

    return (
      <button
        key={item.id}
        type="button"
        disabled={item.disabled}
        aria-current={item.active ? "page" : undefined}
        onClick={item.onSelect}
        className={classes}
      >
        {inner}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Primary navigation"
          className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col justify-between border-r border-outline bg-surface-card lg:flex"
        >
          <div className="space-y-6 p-4">
            <div className="px-2 py-1">
              <Link href="/" className="inline-flex rounded-[6px]">
                <BrandMark />
              </Link>
            </div>

            <nav aria-label="Main sections" className="space-y-1">
              {navItems.map(renderDesktopNavItem)}
            </nav>
          </div>

          {utilityItems.length > 0 && (
            <div className="space-y-1 border-t border-outline p-4">
              {utilityItems.map((item) => {
                const Icon = item.icon;
                const classes =
                  "flex w-full items-center gap-2 rounded-[6px] px-2.5 py-2 text-left text-[13px] font-medium leading-[18px] text-on-surface-muted transition-colors duration-150 hover:bg-surface-muted hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-55";

                if (item.href && !item.disabled) {
                  return (
                    <Link key={item.id} href={item.href} prefetch className={classes}>
                      <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                }

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.disabled}
                    onClick={item.onSelect}
                    className={classes}
                  >
                    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-outline bg-surface-card px-4 lg:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <div className="lg:hidden">
                <BrandMark label={breadcrumbLabel} />
              </div>
              <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-[13px] lg:flex">
                <span className="font-medium text-on-surface-muted">Carefolio</span>
                <span aria-hidden="true" className="text-on-surface-muted">
                  /
                </span>
                <span className="font-semibold text-on-surface">{breadcrumbLabel}</span>
              </nav>
            </div>

            <div className="flex shrink-0 items-center gap-2">{headerRight}</div>
          </header>

          {/* Content */}
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 lg:px-6 lg:pb-8">
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Overflow Drawer */}
      {moreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="More navigation links"
          className="fixed inset-x-0 bottom-16 z-40 border-t border-outline bg-surface-card p-4 shadow-overlay lg:hidden"
        >
          <div className="mb-2 flex items-center justify-between border-b border-outline pb-2">
            <span className="text-[13px] font-semibold text-on-surface">More</span>
            <button
              type="button"
              onClick={() => setMoreOpen(false)}
              aria-label="Close navigation drawer"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-on-surface-muted hover:bg-surface-muted"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-1">
            {mobileOverflow.map((item) => {
              const Icon = item.icon;
              const cls =
                "flex w-full items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-left text-[13px] font-medium text-on-surface hover:bg-surface-muted disabled:opacity-55";

              if (item.href && !item.disabled) {
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    prefetch
                    onClick={() => setMoreOpen(false)}
                    className={cls}
                  >
                    <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-on-surface-muted" />
                    <span>{item.label}</span>
                  </Link>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => {
                    item.onSelect?.();
                    setMoreOpen(false);
                  }}
                  className={cls}
                >
                  <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-on-surface-muted" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-4 border-t border-outline bg-surface-card lg:hidden"
      >
        {mobilePrimary.map((item) => {
          const Icon = item.icon;
          const cls = cn(
            "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium leading-4",
            item.disabled && "opacity-55",
            item.active ? "text-primary" : "text-on-surface-muted",
          );

          if (item.href && !item.disabled) {
            return (
              <Link
                key={item.id}
                href={item.href}
                prefetch
                aria-current={item.active ? "page" : undefined}
                className={cls}
              >
                <Icon aria-hidden="true" className="h-5 w-5" />
                <span className="max-w-full truncate px-1">{item.label}</span>
              </Link>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              aria-current={item.active ? "page" : undefined}
              onClick={item.onSelect}
              className={cls}
            >
              <Icon aria-hidden="true" className="h-5 w-5" />
              <span className="max-w-full truncate px-1">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((prev) => !prev)}
          className={cn(
            "flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium leading-4",
            moreOpen ? "text-primary" : "text-on-surface-muted",
          )}
        >
          <Menu aria-hidden="true" className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
