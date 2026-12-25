// The level menu outside the Everyday view — the full app's header opens it (a lazy chunk: the button is all the
// full app carries; the menu, its texts and its look come with the first press).
// Rendered into <body>: inside the header the glass of the bar became the backdrop of the menu, so the page under
// the header showed through it unblurred (Dec 2026) — the same reason Radix portals its popovers.
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import './base.css';
import { useLazyNs } from '@/i18n/lazyNs';
import { useAuth } from '@/lib/AuthContext';
import { useAsistent } from '@/lib/AsistentContext';
import { switchLevel } from '@/lib/uiLevel';
import { LevelMenu } from './BaseDialogs';

export default function LevelSwitch({ anchor, current, onClose }) {
  const ready = useLazyNs('base');
  const { user, patchUser } = useAuth();
  const navigate = useNavigate();
  const A = useAsistent();
  if (!ready) return null;
  const pick = (level) => {
    onClose();
    // the full app is also visited from Everyday ("Open the map": the account stays there, BaseVisitBar): there "Expert"
    // makes the visit a switch for good and keeps the page — it did nothing, as the level of the page; otherwise the
    // level of the page is no switch
    if (level === current) {
      if (level === 'full' && user && user.ui_level === 'base') switchLevel(level, user, patchUser);
      return;
    }
    // the side panel opened in the full app does not come along: on a wide window it stayed open over Everyday,
    // which opens its assistant from its own field (Richard 24 Dec 2026)
    if (level === 'base') A.setOpen(false);
    navigate(switchLevel(level, user, patchUser));
  };
  return createPortal(<LevelMenu anchor={anchor} onClose={onClose} onPick={pick} current={current} />, document.body);
}
