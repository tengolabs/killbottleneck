import * as React from "react"

import { cn } from "@/lib/utils"

/** @typedef {React.InputHTMLAttributes<HTMLInputElement>} InputProps */

const Input = React.forwardRef(/** @type {React.ForwardRefRenderFunction<HTMLInputElement, InputProps>} */ (({ className, type, ...props }, ref) => {
  return (
    (<input
      type={type}
      className={cn(
        "flex h-9 w-full rounded-md border bg-transparent px-3 py-1 text-base kb-field file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      ref={ref}
      {...props} />)
  );
}))
Input.displayName = "Input"

export { Input }
