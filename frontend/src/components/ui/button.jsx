import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

// The look of a button lives in styles/components.css (.kb-btn and its variants): one place for the app and
// for the lite app, which must not import this file (Radix) and writes the same class names by hand.
// A utility passed through `className` still wins — component classes come before utilities in the stylesheet.
const buttonVariants = cva(
  "kb-btn",
  {
    variants: {
      variant: {
        default: "kb-btn-primary",
        destructive: "kb-btn-destructive",
        outline: "kb-btn-outline",
        secondary: "kb-btn-secondary",
        ghost: "kb-btn-ghost",
        link: "kb-btn-link",
      },
      size: {
        default: "",
        sm: "kb-btn-sm",
        lg: "kb-btn-lg",
        icon: "kb-btn-icon",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * @typedef {React.ButtonHTMLAttributes<HTMLButtonElement> & {
 *   variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link',
 *   size?: 'default' | 'sm' | 'lg' | 'icon',
 *   asChild?: boolean,
 * }} ButtonProps
 */

const Button = React.forwardRef(/** @type {React.ForwardRefRenderFunction<HTMLButtonElement, ButtonProps>} */ (({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    (<Comp
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props} />)
  );
}))
Button.displayName = "Button"

export { Button, buttonVariants }
