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
  const s = q.toString();
  return s ? "?" + s : "";
}

export default function DemoEnter() {
  const { t } = useTranslation("ukazka");
  const [failed, setFailed] = useState(false);
  const enter = useCallback(() => {
    setFailed(false);
    // the look: Peach (the account's skin, set by the seed) in light mode — the browser keeps light/dark, without a
    // choice it follows the system, so a dark-mode visitor would see the dark variant. Set first, so even this
    // short screen is light (Richard 1 Dec 2026 saw it dark).
    setTheme("light");
    // one request signs the visitor in as the shared demo account (server demo.js)
    pb.send("/api/kb/demo/enter", { method: "POST" })
      .then(async (res) => {
        pb.authStore.save(res.token, res.record);
        await clearOfflineData();
        // the demo's own language (EN at demo., CS at ukazka.), not the browser's: saved before the reload,
        // so the app starts in it instead of flashing the browser language until the account loads
        await setLang(res.record?.language);
      })
      // the assistant is what the demo shows first (Richard 30 Nov 2026: "the assistant is closed, normally it is
      // open"): a new browser remembers no panel state, so the visitor would land with it closed. Opened on wide
      // screens only — on a phone (< 640 px, Tailwind `sm:`) the panel covers the whole page.
      .then(() => { if (window.matchMedia("(min-width: 640px)").matches) ulozKlic(KEY_OPEN, "1"); })
      // a full load, not navigate(): every cache (config, organization) starts clean for the new sign-in.
      // Campaign marks (utm_*) go along: the visit counting (DemoBanner) starts only inside, so without them
      // a visitor from an ad would count as a direct one (Richard 1 Dec 2026: a YouTube test campaign).
      .then(() => window.location.replace("/" + campaignQuery()))
      .catch(() => setFailed(true));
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

