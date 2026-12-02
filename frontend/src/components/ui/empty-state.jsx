import * as React from "react"

import { cn } from "@/lib/utils"

// Presentation only: the frame of an empty screen — an icon in a soft tile, a title, one sentence and one
// action. Texts come from the caller (i18n lives with the screen), so every empty state looks the same
// without this file knowing what is missing.
//   <EmptyState icon={CheckSquare} title={t('empty.title')} action={<Button …/>}>{t('empty.hint')}</EmptyState>
function EmptyState({ icon: Icon, title, children, action, className, ...props }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)} {...props}>
      {Icon ? (
        <div className="kb-empty-icon mb-4 flex h-16 w-16 items-center justify-center rounded-2xl">
          <Icon className="h-7 w-7" aria-hidden="true" />
        </div>
      ) : null}
      {title ? <h3 className="font-heading text-lg font-semibold">{title}</h3> : null}
      {children ? <p className="mt-1 max-w-md text-sm text-muted-foreground">{children}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  )
}

export { EmptyState }
