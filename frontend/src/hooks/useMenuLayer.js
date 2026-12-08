import { useCallback, useState } from 'react';
import { useLayer } from '@/hooks/useLayer';

// A library menu, popover or select as a layer: the library keeps its own Esc and click beside, the layer adds the
// browser's back. Works for controlled (`open`) and uncontrolled roots alike; returns the props for the root.
// A file of its own: the phone version (lite) has no library menus and must not carry this.
// Level 9: a menu is always on top of the window it was opened from.
export function useMenuLayer({ open: given, defaultOpen, onOpenChange }) {
  const [own, setOwn] = useState(!!defaultOpen);
  const isOpen = given !== undefined ? given : own;
  const change = useCallback((v) => { setOwn(v); if (onOpenChange) onOpenChange(v); }, [onOpenChange]);
  useLayer(isOpen, () => change(false), { level: 9, esc: false, focus: false }); // the library returns the focus of its menus itself
  return { open: isOpen, onOpenChange: change };
}
