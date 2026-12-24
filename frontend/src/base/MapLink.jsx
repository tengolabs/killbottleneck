// A link to a project or a task — an e-mail button, the bell, a copied address: /map/<id>?node=…[&open=1][&asistent=…]
// (server: helpers.js notifyTargetPath, mailContent.js itemUrl). A person whose account is in Everyday gets it in
// Everyday: /base/p/<id> with the same parameters (BaseApp opens the task or starts the assistant). Everybody else
// gets the map exactly as before: Expert, Focus, an account that never chose a level — and a person in Everyday who
// is visiting the full app ("Open the map" = lib/uiLevel.js markBaseVisit). A map Everyday does not list (the
// organisation chart, an archived project) or cannot read opens in the full app, which says what it is or why not —
// as a visit, with the bar back to Everyday.
// Lazy (App.jsx): every byte of App.jsx is in the Focus bundle (tests/lite-bundle.js).
import { lazy, useEffect, useState } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { resolveLevel } from '@/lib/liteMode';
import { baseVisitBack, markBaseVisit } from '@/lib/uiLevel';
import { pb } from '@/api/pb';

const GoalMapEditor = lazy(() => import('@/pages/GoalMapEditor'));

export default function MapLink() {
  const { user } = useAuth();
  const { id } = useParams();
  const { search } = useLocation();
  const everyday = !!user && resolveLevel(user) === 'base' && !baseVisitBack();
  const [where, setWhere] = useState({ id: '', to: '' }); // to: 'base' | 'map' once known for this id
  useEffect(() => {
    if (!everyday) return undefined;
    let on = true;
    const visit = () => { markBaseVisit('/base'); setWhere({ id, to: 'map' }); };
    pb.collection('goalmaps').getOne(id, { fields: 'kind,archived' })
      .then((m) => { if (!on) return; if (m.kind === 'org' || m.archived) visit(); else setWhere({ id, to: 'base' }); })
      .catch(() => { if (on) visit(); });
    return () => { on = false; };
  }, [everyday, id]);
  if (!everyday) return <GoalMapEditor />;
  if (where.id !== id) return null; // a moment: is this a project Everyday shows?
  if (where.to === 'base') return <Navigate to={`/base/p/${id}${search}`} replace />;
  return <GoalMapEditor />;
}
