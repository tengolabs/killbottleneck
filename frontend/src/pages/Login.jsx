import React, { useState, useEffect, lazy, Suspense } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18next from "i18next";
import PasswordInput from "@/components/shared/PasswordInput";
import { base44 } from "@/api/base44Client";
import { loadKbConfig } from "@/hooks/useKbConfig";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LogIn, Mail, Loader2 } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { isNativeShell } from "@/lib/nativeShell";
import { isDesktopShell } from "@/lib/shell";
import { getServerUrl, clearServerUrl } from "@/lib/serverUrl";
import { safeNext } from "@/lib/safeNext";
import { useAuth, SESSION_ENDED_KEY } from "@/lib/AuthContext";
import { rememberShareInvite, claimShareInvite, stripInviteFromAddress } from "@/lib/shareInvite";
// a signed-out visitor of the demo instance goes straight in (no form, no extra button) — a lazy chunk,
// customers' sign-in page never loads it (lite-bundle.js budget)
const DemoEnter = lazy(() => import("@/pages/DemoEnter"));

// Read once per page load and removed right away, so a reload does not repeat it; kept in the
// module because the form remounts (language switch) before the person has read it.
let sessionEnded = false;
try {
  sessionEnded = !!sessionStorage.getItem(SESSION_ENDED_KEY);
  sessionStorage.removeItem(SESSION_ENDED_KEY);
} catch { /* no storage → no note */ }

export default function Login() {
  const { t } = useTranslation("auth");
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // The sign-in ended under an open tab (password reset by the administrator, expired
  // token): say why the person is looking at this form again.
  const [error, setError] = useState(() => (sessionEnded ? i18next.t("errors:auth.sessionEnded") : ""));
  const [loading, setLoading] = useState(false);
  // Obnova hesla e-mailem má smysl JEN když instance umí odesílat poštu. Self-host
  // bez SMTP jinak nabízel „Zapomněli jste heslo?", server odpověděl 204 (v pořádku)
  // a mail nikdy nedorazil — člověk čekal na zprávu, která neexistuje, a přišel
  // o účet. Tichý slib je horší než chybějící tlačítko. (Ostrý nález 11. 8. 2026.)
  // `null` = ještě nevíme; do té doby odkaz nesvítí, ať neproblikne a nezmizí.
  const [emailEnabled, setEmailEnabled] = useState(null);
  // public demo instance: the sign-in form is replaced by the automatic entry
  const [demo, setDemo] = useState(false);
  // JEDEN dotaz na /config obsluhuje obojí (spojeno při rebase 11. 8. — dvě
  // vlny přidaly každá svůj fetch téhož endpointu):
  //  · email_enabled — viz komentář výše (obnova hesla jen se SMTP),
  //  · claimed — panensky čistá instance: „Vítejte zpět" nedává smysl, když tu
  //    ještě nikdo není (Richard 11. 8.) → rovnou na založení účtu správce.
  //    Při výpadku dotazu se nic neděje — zůstane login jako dřív.
  useEffect(() => {
    loadKbConfig()
      .then((cfg) => {
        setEmailEnabled(!!cfg?.email_enabled);
        setDemo(!!cfg?.demo);
        // na registraci se posílá JEN když registrace vůbec může projít:
        // hostovaný box bez aktivačního kódu ji má fail-closed zavřenou
        // (server by odmítl) — tam zůstává login (Richard 11. 8.)
        if (cfg && cfg.claimed === false && (!cfg.hosted || cfg.setup_code_required)) {
          navigate("/register" + window.location.search, { replace: true });
        }
      })
      .catch(() => setEmailEnabled(false));
  }, [navigate]);

  // Aplikace pro Windows: kdo přihlášený JE, nemá na přihlášení co dělat — rovnou tam, kam
  // mířil. Po výpadku serveru poslala chráněná stránka na /login, přihlášení ale zůstalo
  // platné a po obnovení okna by člověk zbytečně viděl formulář s heslem (adresní řádek,
  // kterým by odešel, aplikace nemá). V prohlížeči ne: tam /login slouží i k přihlášení
  // za jiného člověka bez odhlášení (a tak to dělají i testy).
  useEffect(() => {
    if (isAuthenticated && isDesktopShell()) navigate(safeNext(new URLSearchParams(window.location.search).get("next")), { replace: true });
  }, [isAuthenticated, navigate]);

  // ?invite= — one-time token from a share invitation (the invited person already has an
  // account and signs in instead of signing up); confirmed right after sign-in
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("invite");
    if (!token) return;
    rememberShareInvite(token);
    stripInviteFromAddress(); // the token must not stay in the address bar / browser history
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    sessionEnded = false;
    setError("");
    setLoading(true);
    try {
      await base44.auth.loginViaEmailPassword(email, password);
      try {
        await claimShareInvite();
      } catch (err) {
        // signed in, only the invitation was refused — say so and stay here
        setError(err?.response?.error || err?.message || t("register.inviteFailed"));
        return;
      }
      // ?next= — návrat tam, odkud přihlášení přišlo (OAuth consent apod.).
      // Musí zůstat na NAŠEM originu: startsWith("/") nestačí, prohlížeč
      // normalizuje `\` na `/`, takže `/\evil.com` by se stalo `//evil.com`
      // (protocol-relative) = open redirect. Proto přes URL a shodu originu.
      // replace, not href: the sign-in form must not stay in the history — back from the app led straight to it
      // (Richard 17 Nov 2026, mouse back button in a Brain training game)
      window.location.replace(safeNext(new URLSearchParams(window.location.search).get("next")));
    } catch (err) {
      setError(err.message || t("login.error"));
    } finally {
      setLoading(false);
    }
  };

  if (demo) return <Suspense fallback={null}><DemoEnter /></Suspense>;

  return (
    <AuthLayout
      icon={LogIn}
      title={t("login.title")}
      subtitle={t("login.subtitle")}
      footer={
        <>
          {t("login.noAccount")}{" "}
          <Link to={"/register" + window.location.search} className="text-primary font-medium hover:underline">
            {t("login.createAccount")}
          </Link>
          {isNativeShell() && (
            // Změna serveru = smazat volbu a plný reload na ServerPicker.
            // Kontextový odkaz, ne položka navigace (anti-bloat).
            <span className="block mt-2">
              {t("serverPicker.currentServer", { host: new URL(getServerUrl() || window.location.origin).host })}{" "}
              <button
                type="button"
                className="text-primary font-medium hover:underline"
                onClick={async () => { await clearServerUrl(); window.location.href = "/"; }}
              >
                {t("serverPicker.changeServer")}
              </button>
            </span>
          )}
          {isDesktopShell() && (
            // Aplikace pro Windows: kam se člověk přihlašuje (podobné jméno = cizí firma)
            // a cesta zpět na výběr organizace, který drží rám (product/desktop).
            <span className="block mt-2">
              {t("serverPicker.desktopOrganization", { host: window.location.host })}{" "}
              <button
                type="button"
                className="text-primary font-medium hover:underline"
                onClick={() => window.kbDesktop.changeOrganization()}
              >
                {t("serverPicker.desktopChange")}
              </button>
            </span>
          )}
        </>
      }
    >
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">{t("login.emailLabel")}</Label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              id="email"
              type="email"
              autoComplete="email"
              autoFocus
              placeholder={t("login.emailPlaceholder")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="pl-10 h-12"
              required
            />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t("login.passwordLabel")}</Label>
            {emailEnabled === false ? (
              <span className="text-xs text-muted-foreground">{t("login.forgotNoEmail")}</span>
            ) : emailEnabled ? (
              <Link to="/forgot-password" className="text-xs text-primary hover:underline">
                {t("login.forgot")}
              </Link>
            ) : null}
          </div>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        <Button type="submit" className="w-full h-12 font-medium" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              {t("login.submitting")}
            </>
          ) : (
            t("login.submit")
          )}
        </Button>
      </form>

      {/* Google OAuth potřebuje browser redirect flow — v nativním obalu až s
          @capacitor/browser + deep linkem (fáze 4), do té doby skrýt. */}
      {!isNativeShell() && <GoogleAuthButton label={t("login.google")} onError={setError} />}
    </AuthLayout>
  );
}
