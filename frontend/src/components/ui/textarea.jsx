import * as React from "react"

import { cn } from "@/lib/utils"

/** @typedef {React.TextareaHTMLAttributes<HTMLTextAreaElement>} TextareaProps */

const Textarea = React.forwardRef(/** @type {React.ForwardRefRenderFunction<HTMLTextAreaElement, TextareaProps>} */ (({ className, ...props }, ref) => {
  return (
    (<textarea
      className={cn(
        "flex min-h-[60px] w-full rounded-md border bg-transparent px-3 py-2 text-base kb-field placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props} />)
  );
}))
Textarea.displayName = "Textarea"

export { Textarea }
