import React, { useEffect, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Compass, Loader2 } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import { Button } from "@/components/ui/button";
import { pb } from "@/api/pb";
import { clearOfflineData } from "@/api/base44Client";
import { ulozKlic } from "@/lib/storageKeys";
import { KEY_OPEN } from "@/lib/AsistentContext";
import { setTheme } from "@/lib/theme";
import { setLang } from "@/lib/lang";
import "@/i18n/ukazka";

// Public demo (server demo.js, KB_DEMO=1). The website's "Explore the demo" button links
// straight to /enter (alias /vstup): one click and the visitor is inside, no form. The signed-out
// page of a demo instance (Login.jsx) is this same screen — Richard 1 Dec 2026: "I want to be straight
// inside" (it used to show one more "Explore the demo" button first).
// only utm_* — nothing else from the address is carried inside
function campaignQuery() {
  const q = new URLSearchParams();
  new URLSearchParams(window.location.search).forEach((v, k) => { if (/^utm_[a-z]+$/.test(k) && v.length <= 100) q.set(k, v); });
  return q;
}
const withQuery = (path, q) => { const s = q.toString(); return s ? `${path}?${s}` : path; };

// A link from the website straight to one place in the demo (Richard 18 Dec 2026: from the website to a bottleneck
// it was four taps on a phone). Map ids change with every nightly reset, so a project goes by its number:
//   /enter?project=2  (/vstup?projekt=2)          → that project's map
//   …&bottlenecks=1   (…&hrdla=1)                 → with the bottleneck badges on
//   /enter?to=tasks   (/vstup?na=ukoly)           → tasks · calendar (kalendar) · organization (organizace)
// Only these fixed places — nothing else from the address decides where the visitor goes.
const PAGES = { tasks: "/tasks", ukoly: "/tasks", calendar: "/kalendar", kalendar: "/kalendar", organization: "/organizace", organizace: "/organizace" };
async function landing() {
  const q = new URLSearchParams(window.location.search);
  const number = q.get("project") || q.get("projekt") || "";
  if (/^\d{1,4}$/.test(number)) {
    try {
      // the demo account sees only its own and the team's maps (server rules); a number it cannot see = the home page
      const map = await pb.collection("goalmaps").getFirstListItem(`project_number = ${Number(number)} && archived = false`, { fields: "id" });
      const bottlenecks = q.get("bottlenecks") === "1" || q.get("hrdla") === "1";
      return { path: `/map/${map.id}`, extra: bottlenecks ? new URLSearchParams({ hrdla: "1" }) : null };
    } catch { /* no such project → the home page */ }
  }
  const page = PAGES[String(q.get("to") || q.get("na") || "").toLowerCase()];
  return { path: page || "/", extra: null };
}

// One sign-in per page load. The page can mount twice while signing in (the sign-in re-renders the app around it):
// each mount used to start its own sign-in and its own full load of "/", so the browser threw the first load away
// (net::ERR_ABORTED, seen 11 Dec 2026 on the English demo). Failure clears it, so "Try again" starts anew.
let entering = null;
function enterOnce() {
  if (!entering) {
    entering = (async () => {
      // the look: Peach (the account's skin, set by the seed) in light mode — the browser keeps light/dark, without a
      // choice it follows the system, so a dark-mode visitor would see the dark variant. Set first, so even this
      // short screen is light (Richard 1 Dec 2026 saw it dark).
      setTheme("light");
      // one request signs the visitor in as the shared demo account (server demo.js)
      const res = await pb.send("/api/kb/demo/enter", { method: "POST" });
      pb.authStore.save(res.token, res.record);
      await clearOfflineData();
      // the demo's own language (EN at demo., CS at ukazka.), not the browser's: saved before the reload,
      // so the app starts in it instead of flashing the browser language until the account loads
      await setLang(res.record?.language);
      // the assistant is what the demo shows first (Richard 30 Nov 2026: "the assistant is closed, normally it is
      // open"): a new browser remembers no panel state, so the visitor would land with it closed. Opened on wide
      // screens only — on a phone (< 640 px, Tailwind `sm:`) the panel covers the whole page.
      if (window.matchMedia("(min-width: 640px)").matches) ulozKlic(KEY_OPEN, "1");
      const { path, extra } = await landing();
      const q = campaignQuery();
      if (extra) extra.forEach((v, k) => q.set(k, v));
      // a full load, not navigate(): every cache (config, organization) starts clean for the new sign-in.
      // Campaign marks (utm_*) go along: the visit counting (DemoBanner) starts only inside, so without them
      // a visitor from an ad would count as a direct one (Richard 1 Dec 2026: a YouTube test campaign).
      window.location.replace(withQuery(path, q));
    })().catch((err) => { entering = null; throw err; });
  }
  return entering;
}

export default function DemoEnter() {
  const { t } = useTranslation("ukazka");
  const [failed, setFailed] = useState(false);
  const enter = useCallback(() => {
    setFailed(false);
    enterOnce().catch(() => setFailed(true));
  }, []);
  useEffect(() => { enter(); }, [enter]);
  return (
    // while entering: no words — it lasts a moment and the demo's language is not known until the answer
    // (Richard 1 Dec 2026: on .com this screen was Czech — it followed the visitor's browser)
    <AuthLayout icon={Compass} title={failed ? t("title") : ""} subtitle={failed ? t("failed") : null}>
      {failed ? (
        <Button className="w-full h-12" onClick={enter}>{t("retry")}</Button>
      ) : (
        <div className="flex justify-center py-4" role="status" aria-live="polite" aria-label={t("entering")}>
          <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      )}
    </AuthLayout>
  );
}

