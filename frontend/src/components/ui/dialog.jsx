"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useSpodekHlavicky } from "@/hooks/useSpodekHlavicky"
import { useTranslation } from "react-i18next"
import { useLayer } from "@/hooks/useLayer"

// Dialogy POD horní lištou (Richard 27. 10. 2026: „i v nastavení ať máš pořád horní lištu“ — všechno, na co se
// kliká pod panáčkem): v obalu <PodListouProvider> (UserMenu) je dialog NEmodální, závoj i okno začínají pod
// ukotvenou lištou a lišta zůstává klikací — klik do ní (zvoneček, panáček, navigace) dialog NEzavře, aby
// rozepsaný formulář nezmizel; klik do závoje zavírá jako dosud. Mimo obal (brány, editor uzlu…) beze změny.
const PodListouCtx = React.createContext(false)
const PodListouProvider = ({ children }) => <PodListouCtx.Provider value={true}>{children}</PodListouCtx.Provider>

// Zámek rolování těla po dobu OTEVŘENÉHO dialogu pod lištou (Radix ho v nemodálním režimu nedrží).
// Sedí na kořeni (zná `open`), NE na DialogContent: ten je v DOM stromu React i u zavřeného dialogu
// (UserMenu drží všech 10 dialogů namontovaných s open=false) a zámek pak platil trvale → od v0.90-beta
// nešlo kolečkem rolovat na titulce, v úkolech ani v kalendáři (Richard 28. 10. 2026). Nekontrolovaný
// dialog (bez `open`) si stav hlídá sám přes onOpenChange.

// The lock COUNTS open dialogs instead of remembering "the previous value" per dialog: with two dialogs open at
// once (Clients opened from Time worked) the second one remembered "hidden" as its original value, and when the
// first closed before the second, the second restored "hidden" for good — no page scrolled until a reload.
let bodyScrollLocks = 0
let bodyOverflowBeforeLock = ""
const lockBodyScroll = () => {
  if (bodyScrollLocks === 0) {
    bodyOverflowBeforeLock = document.body.style.overflow
    document.body.style.overflow = "hidden"
  }
  bodyScrollLocks += 1
  let released = false
  return () => {
    if (released) return
    released = true
    bodyScrollLocks -= 1
    if (bodyScrollLocks === 0) document.body.style.overflow = bodyOverflowBeforeLock
  }
}

const Dialog = ({ open, defaultOpen, onOpenChange, ...props }) => {
  const podListou = React.useContext(PodListouCtx)
  const [vnitrni, setVnitrni] = React.useState(!!defaultOpen)
  const otevren = open !== undefined ? open : vnitrni
  const zmena = React.useCallback((v) => { setVnitrni(v); if (onOpenChange) onOpenChange(v) }, [onOpenChange])
  React.useEffect(() => {
    if (!podListou || !otevren) return undefined
    return lockBodyScroll()
  }, [podListou, otevren])
  // browser / phone back closes the open dialog (a confirmation answers "Cancel"); a dialog whose owner refuses to
  // close (unsaved changes) stays and back keeps working — lib/backLayers.js. Always controlled (open={otevren}), so
  // back can close an uncontrolled dialog too. Esc and the click beside are the library's; the dialog only takes its
  // place in the stack of layers, so a custom layer under it does not hear Esc meant for the dialog (hooks/useLayer.js).
  useLayer(otevren, () => zmena(false), { level: 5, esc: false })
  return <DialogPrimitive.Root {...props} open={otevren} onOpenChange={zmena} modal={podListou ? false : props.modal} />
}

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    data-dialog-cover=""
    className={cn(
      "fixed inset-0 z-50 kb-veil",
      className
    )}
    {...props} />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

// size="full" = skoro celoobrazovkové okno (editor uzlu s levým menu kategorií,
// n8n styl — Richard 14. 8. 2026). Default beze změny: max-w-lg, přebíjí se
// className (mimo PodListouProvider se žádný stávající dialog nemění).
// Pod lištou (PodListouProvider, 27. 10. 2026) je dialog NEMODÁLNÍ: Radix pak nezamyká rolování těla ani nedrží
// fokus uvnitř okna — rolování těla zamyká kořen Dialog (jen OTEVŘENÝ), ztráta focus-trapu je vědomý kompromis za
// klikací lištu (zvoneček, panáček) nad otevřeným dialogem.
// overlayClassName = jiný závoj kolem okna (výběr vzhledu: skoro průhledný, ať je změna skinu vidět — Richard 19. 10. 2026)
const DialogContent = React.forwardRef(({ className, children, size, overlayClassName, onInteractOutside, ...props }, ref) => {
  const podListou = React.useContext(PodListouCtx)
  const spodek = useSpodekHlavicky(podListou)
  const { t } = useTranslation("common")
  const zavojRef = React.useRef(null) // this window's own cover: a press on it still closes the window
  // Under the bar the window does not trap focus, and a window opened from the account menu starts with the focus
  // on the avatar in the bar: the first Tab went on into the page under the window, which the library reads as
  // "focus left" and closed the window — it could not be used from the keyboard at all. A Tab that would land in
  // the page is turned into the window instead (Shift+Tab to its last control); the bar stays reachable.
  const contentRef = React.useRef(null)
  const lastTab = React.useRef({ at: 0, back: false })
  React.useEffect(() => {
    if (!podListou) return undefined
    const onKey = (e) => { if (e.key === "Tab") lastTab.current = { at: Date.now(), back: e.shiftKey } }
    document.addEventListener("keydown", onKey, true)
    return () => document.removeEventListener("keydown", onKey, true)
  }, [podListou])
  const setRefs = React.useCallback((el) => {
    contentRef.current = el
    if (typeof ref === "function") ref(el); else if (ref) ref.current = el
  }, [ref])
  // v nemodálním režimu Radix závoj nekreslí → vlastní, od spodní hrany lišty; okno vystředěné v pásu pod lištou
  const stylPod = podListou ? { top: `calc(50% + ${spodek / 2}px)`, ...(size === "full" ? { height: `calc(100dvh - ${spodek}px - 2rem)` } : { maxHeight: `calc(100dvh - ${spodek}px - 2rem)` }) } : undefined
  const mimo = (e) => {
    const cil = e.target
    // A press into a notice (toast) is never "beside the window", in any dialog: the notice lies over or next
    // to the window it speaks about and its "Undo" closed that window (the share window, analysis 5 wave 3).
    if (cil && cil.closest && cil.closest('[data-testid="toast-viewport"]')) e.preventDefault()
    // Nor is a press into the app's own question / notice (lib/appDialogs.js) or onto its cover: the second click
    // of a double click on "delete" landed on the cover of the question while the question was still mounting
    // (not yet the top layer for the library) and closed the window that had asked. A press into a different
    // window underneath still closes this one, as before.
    const APP_Q = '[data-testid="potvrzeni-dialog"], [data-testid="oznameni-dialog"]'
    if (cil && cil.closest && (cil.closest(APP_Q) || (cil !== zavojRef.current && cil.matches('[data-dialog-cover]') && document.querySelector(APP_Q)))) e.preventDefault()
    if (podListou && !e.defaultPrevented && String(e.type).includes("focusOutside") && Date.now() - lastTab.current.at < 250
      && !(cil && cil.closest && cil.closest('[data-app-header-obal], [data-app-header], [data-radix-popper-content-wrapper], [role="dialog"]'))) {
      e.preventDefault()
      const box = contentRef.current
      if (box) {
        const stops = [...box.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
          .filter((el) => el.getClientRects().length > 0)
        const to = (lastTab.current.back ? stops[stops.length - 1] : stops[0]) || box
        to.focus()
      }
    }
    if (podListou) {
      // lišta (vč. proužku) a rozbalovací nabídky z ní (zvoneček, panáček — portály Radix) dialog nezavírají;
      // ani oznámení (toasty): leží přes okno a klik do nich („Klíč vytvořen“ přes tlačítko Kopírovat v API klíčích,
      // regrese 27. 10. 2026) nesmí zahodit rozepsaný formulář
      // nor the app's own question / notice (lib/appDialogs.js): it lies over the window that asked and must not
      // close it — neither on opening (focus moves into it) nor on a click on Cancel
      if (cil && cil.closest && cil.closest('[data-app-header-obal], [data-app-header], [data-radix-popper-content-wrapper], [data-testid="toast-viewport"], [data-testid="potvrzeni-dialog"], [data-testid="oznameni-dialog"]')) e.preventDefault()
    }
    if (onInteractOutside) onInteractOutside(e)
  }
  return (
  <DialogPortal>
    {podListou
      ? <div data-dialog-zavoj className={cn("fixed left-0 right-0 bottom-0 z-50 kb-veil", overlayClassName)} style={{ top: spodek }} />
      : <DialogOverlay ref={zavojRef} className={overlayClassName} />}
    <DialogPrimitive.Content
      ref={setRefs}
      data-pod-listou={podListou ? "1" : undefined}
      style={stylPod}
      onInteractOutside={mimo}
      className={cn(
        "fixed left-[50%] top-[50%] z-50 grid w-full translate-x-[-50%] translate-y-[-50%] gap-4 border p-6 kb-window sm:rounded-lg",
        size === "full" ? "w-[96vw] max-w-[1400px] h-[92dvh] p-0 overflow-hidden" : "max-w-lg",
        podListou && size !== "full" ? "overflow-y-auto" : "",
        className
      )}
      {...props}>
      {children}
      <DialogPrimitive.Close
        className="kb-tap-area absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
        <X className="h-4 w-4" />
        <span className="sr-only">{t("actions.close")}</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}) => (
  <div
    className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)}
    {...props} />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}) => (
  <div
    className={cn("kb-window-foot flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props} />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold leading-none tracking-tight", className)}
    {...props} />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props} />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  PodListouProvider,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
