import * as React from "react"

import { cn } from "@/lib/utils"

// Presentation only: blocks that stand in for content while it loads (styles/components.css → .kb-skeleton).
// No logic and no texts of their own — the caller decides when to show them and says what is loading
// (pass `label`, read by screen readers). The shared "list state" (loading / empty / error) planned in the
// whole-app analysis is meant to use these instead of drawing its own.
function Skeleton({ className, ...props }) {
  return <div aria-hidden="true" className={cn("kb-skeleton", className)} {...props} />
}

function SkeletonRows({ rows = 4, label, className }) {
  return (
    <div role="status" aria-busy="true" className={cn("space-y-2", className)}>
      {label ? <span className="sr-only">{label}</span> : null}
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
    </div>
  )
}

function SkeletonCard({ label, className }) {
  return (
    <div role="status" aria-busy="true" className={cn("rounded-xl border p-5 kb-card", className)}>
      {label ? <span className="sr-only">{label}</span> : null}
      <Skeleton className="mb-3 h-10 w-10" />
      <Skeleton className="mb-2 h-4 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
    </div>
  )
}

export { Skeleton, SkeletonRows, SkeletonCard }
