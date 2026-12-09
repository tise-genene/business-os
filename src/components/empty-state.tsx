import Link from "next/link";
import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  phaseLabel?: string;
  actionHref?: string;
  actionLabel?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  phaseLabel,
  actionHref,
  actionLabel,
}: EmptyStateProps) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-xs">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#eef3fb] text-[#1e4d9b]">
        <Icon className="h-6 w-6" />
      </div>
      {phaseLabel ? (
        <span className="mb-2 inline-block rounded-full bg-[#fbf7eb] px-3 py-0.5 text-xs font-semibold text-[#8c6d1f] ring-1 ring-[#c9a84c]/40">
          {phaseLabel}
        </span>
      ) : null}
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">{description}</p>
      {actionHref && actionLabel ? (
        <div className="mt-5">
          <Link
            href={actionHref}
            className="inline-flex items-center rounded-lg bg-[#1e4d9b] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#163a76]"
          >
            {actionLabel}
          </Link>
        </div>
      ) : null}
    </div>
  );
}
