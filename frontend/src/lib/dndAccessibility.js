import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

// Screen-reader texts for dnd-kit (DeepSeek docs tester 16. 12. 2026: after a drop the reader said the library's English
// "Draggable item … was dropped over droppable area …" in a Czech app). dnd-kit only knows ids, so a draggable's name comes
// from its `data` (title, or a calendar label's item) and the caller turns a drop target id into words (`describeTarget`).
const nameOf = (entry) => {
  const d = (entry && entry.data && entry.data.current) || {};
  return d.title || (d.stitek && d.stitek.item && d.stitek.item.title) || '';
};
// `denied` in the data = the reason this one may not be moved: it is said instead of "picked up", then nothing more
const deniedOf = (entry) => entry?.data?.current?.denied || '';

export function useDndAccessibility(describeTarget) {
  const { t } = useTranslation('common');
  return useMemo(() => {
    const item = (a) => nameOf(a) || t('dnd.item');
    const target = (o) => (o && describeTarget ? describeTarget(o) : '') || t('dnd.area');
    return {
      screenReaderInstructions: { draggable: t('dnd.instructions') },
      announcements: {
        onDragStart: ({ active }) => deniedOf(active) || t('dnd.start', { item: item(active) }),
        onDragOver: ({ active, over }) => (deniedOf(active) ? undefined : over ? t('dnd.over', { item: item(active), target: target(over) }) : t('dnd.outside', { item: item(active) })),
        onDragEnd: ({ active, over }) => (deniedOf(active) ? undefined : over ? t('dnd.dropped', { item: item(active), target: target(over) }) : t('dnd.droppedOutside', { item: item(active) })),
        onDragCancel: ({ active }) => (deniedOf(active) ? undefined : t('dnd.cancel', { item: item(active) })),
      },
    };
  }, [t, describeTarget]);
}
