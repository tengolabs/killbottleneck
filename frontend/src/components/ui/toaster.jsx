import i18next from "i18next";
import { useToast } from "@/components/ui/use-toast";
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast";

// Two places: failures and plain messages in the corner as always; the ONE notice of the action
// just done (lib/undoNotice.jsx, `slot`) has its own. Here is its fixed place: the middle of the
// bottom edge on a computer; on a phone bottom left, narrower than the screen (the column of row
// buttons and the round "+" stay free) and above the bottom navigation — measured for the phone
// version. The full app moves it to a free spot when it appears (lib/noticePlace.js).
const SLOT_CLASS = "pointer-events-none fixed left-0 bottom-16 z-[100] flex items-start max-w-[calc(100%-9rem)] p-2 sm:inset-x-0 sm:bottom-0 sm:max-w-none sm:justify-center sm:p-4";

// `open` / `onOpenChange` come from use-toast: the cross dismisses through them (the plain <div>
// has nothing to do with them — the cross used to do nothing at all)
// The notice of the last action on a phone is two lines: what happened, then the name of the thing (cut to one
// line) with "Undo" beside it — no taller than one row of the list. In its narrow place it used to wrap into
// five lines and lie over two rows of the list (found 18. 12. 2026). From sm up: text on the left, "Undo" right.
// Without "Undo" a long title takes both lines and the name gives way: "Done. Next due Tue, Dec 29" is there for its
// end, and cut to one line it lost the date on every common phone.
const one = ({ id, title, description, action, duration: _d, slot, open: _o, onOpenChange, ...props }) => (slot ? (
  <Toast key={id} data-testid="action-notice" className="max-w-[420px] grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 space-x-0 p-2.5 pr-7 sm:p-6 sm:pr-8" {...props}>
    {action ? (<>
      {title && <ToastTitle className="col-span-2 row-start-1 truncate sm:col-span-1 sm:whitespace-normal">{title}</ToastTitle>}
      {description && <ToastDescription className="col-start-1 row-start-2 truncate sm:whitespace-normal">{description}</ToastDescription>}
      <div className="col-start-2 row-start-2 sm:row-start-1 sm:row-span-2">{action}</div>
    </>) : (
      <div className="col-span-2 max-h-[2.625rem] space-y-0.5 overflow-hidden sm:max-h-none">
        {title && <ToastTitle className="line-clamp-2 sm:line-clamp-none">{title}</ToastTitle>}
        {description && <ToastDescription className="truncate sm:whitespace-normal">{description}</ToastDescription>}
      </div>
    )}
    <ToastClose aria-label={i18next.t("common:actions.close")} onClick={() => onOpenChange(false)} />
  </Toast>
) : (
  <Toast key={id} {...props}>
    <div className="grid gap-1">
      {title && <ToastTitle>{title}</ToastTitle>}
      {description && <ToastDescription>{description}</ToastDescription>}
    </div>
    {action}
    <ToastClose aria-label={i18next.t("common:actions.close")} onClick={() => onOpenChange(false)} />
  </Toast>
));

export function Toaster() {
  const { toasts } = useToast();
  const slot = toasts.filter((t) => t.slot);
  return (
    <>
      <ToastProvider>
        {toasts.filter((t) => !t.slot).map(one)}
        <ToastViewport />
      </ToastProvider>
      {slot.length > 0 && <div data-testid="toast-viewport" data-slot="action" className={SLOT_CLASS}>{slot.map(one)}</div>}
    </>
  );
} 