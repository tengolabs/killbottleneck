import CommentThread from '@/components/shared/CommentThread';

// Komentáře uzlu
export default function CommentsSection({ s, mapId }) {
  return (
    /* onCountChange drží odznak u kategorie v souladu i po přidání či smazání
       komentáře; prvotní počet načítá useNodeEditState, aby odznak byl vidět
       hned po otevření okna, ne až po vstupu do téhle kategorie */
    <CommentThread
      entity="Comment"
      filter={{ goalmap_id: mapId, node_id: s.node?.id }}
      onCountChange={s.setCommentCount}
    />
  );
}
