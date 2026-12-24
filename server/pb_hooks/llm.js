// Doprava k modelu — JEDINÉ místo, kde se rozhoduje, JAK se model zavolá.
// Prompty, parsování a kontrakt odpovědí zůstávají v ollama.js; tenhle modul
// jen pošle zprávy a vrátí text. Díky tomu přidání dalšího rozhraní neznamená
// druhou sadu promptů (a tím dvojí ladění a tichý drift mezi nimi).
//
// Podporovaná rozhraní:
//   ollama = nativní Ollama /api/chat (beze změny proti stavu před v0.40)
//   openai = OpenAI-kompatibilní /chat/completions — OpenAI, OpenRouter, Groq,
//            Mistral, Together, vLLM, LM Studio, llama.cpp, liteLLM proxy…
//
// ⚠️ Moduly se v izolovaném PocketBase VM nevidí navzájem → require() patří
// dovnitř funkcí, ne na začátek souboru (stejný vzor jako v ollama.js).

const ERR = {
  emptyReply: { cs: "model vrátil prázdnou odpověď", en: "model returned an empty response" },
  emptyThinking: {
    cs: "model spotřeboval celý limit na přemýšlení a nic nenapsal — zvyšte limit nebo zvolte model, který nepřemýšlí",
    en: "the model spent its whole budget on reasoning and wrote nothing — raise the limit or pick a non-reasoning model",
  },
  ollamaHttp: { cs: "Ollama vrátila HTTP {status} (model {model})", en: "Ollama returned HTTP {status} (model {model})" },
  openaiHttp: { cs: "AI služba vrátila HTTP {status}: {detail}", en: "the AI service returned HTTP {status}: {detail}" },
  openaiHttpKratce: {
    cs: "AI služba vrátila HTTP {status} — řekněte to prosím správci instance",
    en: "the AI service returned HTTP {status} — please tell your instance administrator",
  },
  openaiNoToken: { cs: "chybí klíč k AI službě", en: "the AI service key is missing" },
  noUrl: { cs: "chybí adresa AI služby", en: "the AI service address is missing" },
  audioTooBig: { cs: "nahrávka je větší než {mb} MB", en: "the recording is larger than {mb} MB" },
  audioMissing: { cs: "chybí nahrávka", en: "the recording is missing" },
  transcribeFailed: { cs: "přepis se nepovedl: HTTP {status}", en: "transcription failed: HTTP {status}" },
  transcribeEmpty: { cs: "služba nevrátila text přepisu", en: "the service returned no transcript" },
  visionFailed: { cs: "obrázek se teď nepodařilo přečíst — zkuste to prosím za chvíli", en: "the image could not be read right now — please try again shortly" },
};

function msg(lang, key, params) {
  const L = lang === "en" ? "en" : "cs";
  let s = (ERR[key] && ERR[key][L]) || key;
  if (params) for (const k of Object.keys(params)) s = s.split("{" + k + "}").join(params[k]);
  return s;
}

function trimSlashes(s) { return String(s || "").trim().replace(/\/+$/, ""); }

// Adresa, jak ji lidé opravdu zadávají. Přijmeme „https://api.openai.com/v1",
// „…/v1/", „https://openrouter.ai/api/v1" i rovnou nalepený koncový bod
// „…/v1/chat/completions". Bez /v1 na konci ho doplníme — tak to má drtivá
// většina bran; kdo má vlastní cestu (…/api/v2), tu si necháme.
function openaiBase(url) {
  // dotaz i kotva se odřezávají PRVNÍ — jinak by „…/v1/chat/completions?a=1"
  // skončilo jako „…?a=1/v1" (nález panelu 20. 8. 2026)
  let b = String(url || "").trim().split("#")[0].split("?")[0];
  b = trimSlashes(b);
  b = trimSlashes(b.replace(/\/chat\/completions$/i, "").replace(/\/audio\/transcriptions$/i, ""));
  // Verzi doplňujeme jen tehdy, když v cestě žádná není. Kdo má vlastní
  // podcestu s verzí (Gemini „…/v1beta/openai"), tomu ji nepřepisujeme.
  if (!/\/v\d/i.test(b)) b += "/v1";
  return b;
}

// Krátký výtah z chybové odpovědi — ať admin vidí, CO službě vadilo, a nemusí
// hádat z holého čísla.
// ⚠️ Ořez se dělá VŽDY přes .slice(): `toString(body, 300)` druhý argument
// ZAHAZUJE (změřeno v kontejneru — 1999 znaků dovnitř, 1999 ven), takže by se
// do hlášky vysypala celá HTML chybová stránka od proxy.
function errDetail(res) {
  try {
    const j = res.json;
    if (j && j.error) return String(j.error.message || j.error).slice(0, 300);
    if (j && j.message) return String(j.message).slice(0, 300);
  } catch (err) { /* tělo nemusí být JSON */ }
  try { return String(toString(res.body)).slice(0, 300); } catch (err) { return ""; }
}

// Chyba od cizí AI služby. Detail umí nést materiál klíče (OpenAI vrací v 401
// doslova kus klíče) i vnitřní adresy poskytovatele, proto ho dostane JEN
// admin; běžný člen holý stav. Do logu jde vždycky, ať má správce z čeho vyjít.
function chybaSluzby(res, lang, podrobne) {
  const detail = errDetail(res);
  try {
    $app.logger().warn("llm: AI služba odpověděla chybou",
      "status", String(res.statusCode), "detail", detail);
  } catch (err) { /* log je bonus, chyba má přednost */ }
  return new Error(podrobne
    ? msg(lang, "openaiHttp", { status: res.statusCode, detail: detail })
    : msg(lang, "openaiHttpKratce", { status: res.statusCode }));
}

// Ollama za autentizovanou proxy (cloud: api.killbottleneck.com/v1/ollama, 13. 9. 2026):
// když má konfigurace token, jde v hlavičce Authorization; holá ollama ho ignoruje.
function hlavickyOllama(cfg) {
  const h = { "Content-Type": "application/json" };
  if (cfg && cfg.token) h.Authorization = "Bearer " + cfg.token;
  return h;
}

// Kontext modelu: ollama má výchozí num_ctx 4096 a delší prompt TIŠE ořízne od
// začátku (systémový prompt i nástroje) — chat s 5–9k tokeny promptu pak „neposlouchá“.
// KB_CHAT_NUM_CTX / KB_CHAT2_NUM_CTX pošlou num_ctx v každém volání (14. 9. 2026).
function volbyOllama(cfg, o) {
  const n = Number(cfg && cfg.numCtx);
  if (n > 0) o.num_ctx = n;
  return o;
}

// ---------- Ollama (/api/chat) ----------
function chatOllama(cfg, system, user, opts) {
  const { env } = require(`${__hooks}/helpers.js`);
  const lang = opts.lang;
  const base = trimSlashes((cfg && cfg.url) || env("AI_URL") || "http://localhost:11434");
  const model = (cfg && cfg.model) || env("AI_MODEL") || "gpt-oss:20b";
  const payload = {
    model: model,
    stream: false,
    messages: zpravy(system, user, opts).map(naDratOllama),
    options: volbyOllama(cfg, { temperature: teplota(opts), num_predict: opts.numPredict || 4000 }),
  };
  if (opts.json) payload.format = "json";
  if (opts.think !== undefined) payload.think = opts.think;
  const res = $http.send({
    url: base + "/api/chat",
    method: "POST",
    body: JSON.stringify(payload),
    headers: hlavickyOllama(cfg),
    timeout: Number(opts.timeout) || 300,
  });
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(msg(lang, "ollamaHttp", { status: res.statusCode, model: model }));
  }
  const content = res.json && res.json.message && res.json.message.content;
  if (!content) throw new Error(msg(lang, "emptyReply"));
  if (opts.stats) {
    // spotřeba pro log rádce/kvót — ollama počítá i myšlení do eval_count
    opts.stats.model = model; opts.stats.in = res.json.prompt_eval_count || null; opts.stats.out = res.json.eval_count || null;
  }
  return content;
}

// Zprávy pro model: system + (volitelná historie rozhovoru) + poslední dotaz.
// Historie = [{role:"user"|"assistant", content}] — rádce („rozhovor o úkolu")
// ji posílá, ostatní módy ne; kdo ji neposílá, dostane přesně dnešní dvojici.
// opts.obrazky = [{b64, mime}] se připojí k poslednímu dotazu (přepis obrázku, 16. 9. 2026);
// na drát je převádí naDratOllama / naDratOpenAI — každé rozhraní chce jiný tvar.
function zpravy(system, user, opts) {
  const out = [{ role: "system", content: system }];
  const hist = Array.isArray(opts.history) ? opts.history : [];
  for (const m of hist) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
    out.push({ role: m.role, content: String(m.content || "").slice(0, 4000) });
  }
  const posledni = { role: "user", content: user };
  if (Array.isArray(opts.obrazky) && opts.obrazky.length) posledni.obrazky = opts.obrazky;
  out.push(posledni);
  return out;
}
// teplota per volání (rádce chce nižší kvůli faktům), výchozí 0.7 jako dřív
function teplota(opts) {
  const t = Number(opts.temperature);
  return t >= 0 && t <= 2 ? t : 0.7;
}

// ---------- OpenAI-kompatibilní (/chat/completions) ----------
// Uvažující modely (o-series, gpt-5* vč. GPT-5.6 Luna) odmítají temperature ≠ 1 i max_tokens → bohaté
// tělo u nich VŽDY skončilo 400 a každé volání šlo dvakrát; strop délky (MAX_OUTPUT v chat.js) jim navíc spolkne přemýšlení
// a vrátí prázdno (finish_reason length). Poznají se podle jména, nebo podle toho, že odpověď nesla
// reasoning_tokens / že odmítly max_tokens či teplotu — instance si to pamatuje ($app.store, klíč base|model).
// Dostanou rovnou holé tělo s rezervou KB_AI_REASONING_BUDGET (4000) a reasoning_effort KB_AI_REASONING_EFFORT
// („low“; `extra` z prostředí má přednost, „auto“ = neposílat). 30. 9. 2026 — příprava na ostrý test OpenAI.
const jeUvazujici = (model) => /(^|\/)(o\d|gpt-5)/i.test(String(model || ""));
function posliOpenAI(cfg, base, bohate, hole, limit, timeout) {
  const { env } = require(`${__hooks}/helpers.js`);
  const model = (cfg && cfg.model) || "";
  const extra = (cfg && cfg.extra) || null;
  const store = $app.store();
  const klic = "llm:tvar:" + base + "|" + model;
  const posli = (payload) => $http.send({
    url: base + "/chat/completions",
    method: "POST",
    body: JSON.stringify(payload),
    headers: {
      "Content-Type": "application/json",
      // bez klíče hlavičku neposílat (prázdné „Bearer “ není klíč — vlastní llama-server zákazníka bez --api-key, 14. 10. 2026)
      ...((cfg && cfg.token) ? { "Authorization": "Bearer " + cfg.token } : {}),
      // OpenRouter tímhle pozná, odkud volání je; ostatní brány to ignorují
      "HTTP-Referer": "https://killbottleneck.com",
      "X-Title": "killBottleneck",
    },
    timeout: Number(timeout) || 300,
  });
  const pamet = store.get(klic);
  const uvazujici = jeUvazujici(model) || pamet === "uvazujici";
  const rezerva = Number(env("AI_REASONING_BUDGET")) > 0 ? Number(env("AI_REASONING_BUDGET")) : 4000;
  const effort = String(env("AI_REASONING_EFFORT") || "low").toLowerCase();
  const effortZExtra = !!(extra && extra.reasoning_effort !== undefined);
  // holé tělo; uvažujícímu modelu navíc rezerva na přemýšlení a effort (extra z prostředí má přednost)
  const holeTelo = (uvaz) => {
    const t = Object.assign({}, hole);
    if (uvaz) {
      t.max_completion_tokens = limit + rezerva;
      if (effort && effort !== "auto" && !effortZExtra) t.reasoning_effort = effort;
    }
    if (extra) Object.assign(t, extra);
    return t;
  };
  // Effort rejected (400 mentioning reasoning) → try "none" first, then without the parameter. OpenAI
  // /chat/completions on gpt-5.4+ (Luna, mini) rejects function tools together with any effort except "none",
  // and without the parameter it applies its default effort, so that is a 400 too — the assistant with tools
  // did not work at all (verified 2026-11-06). A gateway that does not know effort at all still passes on the
  // second try as before. What worked is remembered per instance, separately for calls with and without tools
  // (the Advisor without tools keeps "low"). Effort set in `extra` is the admin's choice and is never changed.
  const effortKey = "llm:effort:" + base + "|" + model + "|" + (hole && hole.tools ? "tools" : "");
  const zkus = (t) => {
    if (t.reasoning_effort === undefined || effortZExtra) return posli(t);
    const learned = store.get(effortKey);
    const variant = (e) => {
      const v = Object.assign({}, t);
      if (e === "omit") delete v.reasoning_effort; else v.reasoning_effort = e;
      return v;
    };
    let r = posli(learned ? variant(learned) : t);
    if (learned) {
      // What was learned can stop being true (the gateway or the model behind the same name changed):
      // a refusal that names reasoning forgets it and the request is tried from the start (S1-07).
      if (r.statusCode !== 400 || !/reasoning/i.test(errDetail(r))) return r;
      store.remove(effortKey);
      r = posli(t);
    }
    for (const e of (t.reasoning_effort === "none" ? ["omit"] : ["none", "omit"])) {
      if (r.statusCode !== 400 || !/reasoning/i.test(errDetail(r))) break;
      r = posli(variant(e));
      if (r.statusCode >= 200 && r.statusCode < 300) store.set(effortKey, e);
    }
    return r;
  };
  let res;
  if (uvazujici) res = zkus(holeTelo(true));
  else {
    res = posli(extra ? Object.assign({}, bohate, extra) : bohate);
    if (res.statusCode === 400) {
      // odmítnuté max_tokens / teplota = uvažující model, jehož jméno to neprozradí → rovnou s rezervou
      // (jinak by první tah skončil „spotřeboval limit na přemýšlení“) a instance si to pamatuje.
      // Jiné 400 (brána nezná response_format…) se NEpamatuje: Poradce by jinak asistentovi na témže
      // modelu vzal nastavenou teplotu — tam zůstává druhý pokus jako dřív.
      const uvaz = /max_completion_tokens|max_tokens|temperature|reasoning/i.test(errDetail(res));
      res = uvaz ? zkus(holeTelo(true)) : posli(holeTelo(false));
      if (uvaz && res.statusCode >= 200 && res.statusCode < 300) store.set(klic, "uvazujici");
    }
  }
  // odpověď přiznala přemýšlení → příště jako uvažující (rezerva + effort), i když to jméno neprozradí
  try {
    const det = (res.json && res.json.usage && res.json.usage.completion_tokens_details) || {};
    if (res.statusCode >= 200 && res.statusCode < 300 && Number(det.reasoning_tokens) > 0 && pamet !== "uvazujici") store.set(klic, "uvazujici");
  } catch (err) { /* tělo nemusí být JSON */ }
  return res;
}

// Dva pokusy, ne jeden: „OpenAI-kompatibilní" je v praxi rodina rozhraní, ne
// jedno rozhraní. Bohatší tělo (response_format, temperature, max_tokens) umí
// většina, ale ne všichni:
//   · menší brány a starší modely neznají response_format → 400
//   · uvažující modely (o-series, gpt-5*) odmítají temperature ≠ 1 a chtějí
//     max_completion_tokens místo max_tokens → taky 400
// Proto po 400 zopakujeme volání s holým tělem, které bere každý. Opakuje se
// JEN na 400 (chyba tvaru požadavku) — 401/429/5xx opakovat nemá smysl.
function chatOpenAI(cfg, system, user, opts) {
  const lang = opts.lang;
  const base = openaiBase(cfg && cfg.url);
  if (!base || base === "/v1") throw new Error(msg(lang, "noUrl"));
  const model = (cfg && cfg.model) || "";
  const messages = zpravy(system, user, opts).map(naDratOpenAI);
  const limit = opts.numPredict || 4000;

  const bohate = {
    model: model, messages: messages, stream: false,
    temperature: teplota(opts), max_tokens: limit,
  };
  if (opts.json) bohate.response_format = { type: "json_object" };
  // holé tělo: nic, co by šlo odmítnout jako neznámý nebo nepovolený parametr
  // (pole navíc z KB_*_OPENAI_EXTRA — llama-server chat_template_kwargs apod. — přidá posliOpenAI do obou)
  const hole = { model: model, messages: messages, stream: false, max_completion_tokens: limit };

  const res = posliOpenAI(cfg, base, bohate, hole, limit, opts.timeout);
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw chybaSluzby(res, lang, !!(cfg && cfg.podrobneChyby));
  }
  const volba = (res.json && res.json.choices && res.json.choices[0]) || null;
  // odmítnutí modelu (refusal) je taky odpověď — prázdno by vypadalo jako „nic se nestalo“
  const content = volba && volba.message && (volba.message.content || volba.message.refusal);
  if (!content) {
    // ⚠️ Uvažující model umí spotřebovat celý strop na přemýšlení a vrátit
    // prázdný content — pro uživatele to vypadá jako „nic se nestalo". Pozná
    // se to podle finish_reason a musí to skončit srozumitelně, ne tichem.
    if (volba && volba.finish_reason === "length") throw new Error(msg(lang, "emptyThinking"));
    throw new Error(msg(lang, "emptyReply"));
  }
  if (opts.stats) {
    const u = (res.json && res.json.usage) || {};
    opts.stats.model = model; opts.stats.in = u.prompt_tokens || null; opts.stats.out = u.completion_tokens || null;
    const d = u.prompt_tokens_details || {}; opts.stats.cached = d.cached_tokens || 0;
  }
  return content;
}

// Jediný vstup pro celý produkt. opts: {json, numPredict, think, lang, history, temperature, stats}
function llmChat(cfg, system, user, opts) {
  const o = opts || {};
  o.lang = o.lang === "en" ? "en" : "cs";
  const provider = String((cfg && cfg.provider) || "ollama").toLowerCase();
  if (provider === "openai") return chatOpenAI(cfg, system, user, o);
  return chatOllama(cfg, system, user, o);
}

// ---------- přepis řeči (OpenAI /audio/transcriptions) ----------
// Prohlížeč posílá nahrávku jako base64 v JSONu (kontrakt naší brány), OpenAI
// ji chce jako multipart soubor. Převod jde uvnitř PocketBase VM: base64 do
// dočasného souboru → busybox `base64 -d` → $filesystem.fileFromPath → FormData.
// (Ověřeno na živém kontejneru, ne odhadem — čistě JS dekód 25MB base64 by
// v goja jen zbytečně žral paměť.)
const MAX_AUDIO_MB = 25; // strop OpenAI i naší brány

function llmTranscribe(cfg, body, lang) {
  const L = lang === "en" ? "en" : "cs";
  const b64 = String((body && body.audio_base64) || "");
  if (!b64) throw new Error(msg(L, "audioMissing"));
  if (b64.length * 3 / 4 > MAX_AUDIO_MB * 1024 * 1024) {
    throw new Error(msg(L, "audioTooBig", { mb: MAX_AUDIO_MB }));
  }
  const { env } = require(`${__hooks}/helpers.js`);
  const base = openaiBase(cfg && cfg.url);
  if (!base || base === "/v1") throw new Error(msg(L, "noUrl"));
  // model přepisu: z administrace, jinak z prostředí, jinak výchozí OpenAI
  // (Groq má „whisper-large-v3", proto se to musí dát přenastavit)
  const model = (cfg && cfg.transcribeModel) || env("AI_TRANSCRIBE_MODEL") || "whisper-1";
  // Přípona rozhoduje, jak služba nahrávku přečte — ale do shellu smí jít jen
  // to, co jsme sami prohlédli. Ze jména od klienta bereme VÝHRADNĚ příponu
  // a jen z bezpečné abecedy; zbytek jména zahazujeme.
  const m = String((body && body.filename) || "").toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  const ext = m ? m[1] : "webm";
  const stem = $os.tempDir() + "/kb-audio-" + $security.randomString(12);
  const b64Path = stem + ".b64";
  const binPath = stem + "." + ext;
  try {
    $os.writeFile(b64Path, b64, 0o600);
    $os.cmd("sh", "-c", "base64 -d < '" + b64Path + "' > '" + binPath + "'").run();
    const form = new FormData();
    form.append("file", $filesystem.fileFromPath(binPath));
    form.append("model", model);
    form.append("language", L);
    form.append("response_format", "json");
    if (cfg && cfg.vad) form.append("vad_filter", "true"); // speaches/faster-whisper: bez filtru ticha si na tichu vymýšlí text
    const res = $http.send({
      url: base + "/audio/transcriptions",
      method: "POST",
      body: form,
      // prázdný token = žádná hlavička (vlastní whisper bez klíče; „Bearer “ naprázdno některé servery odmítnou)
      headers: (cfg && cfg.token) ? { "Authorization": "Bearer " + cfg.token } : {},
      timeout: 600, // dlouhá nahrávka legitimně trvá minuty
    });
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(msg(L, "transcribeFailed", { status: res.statusCode }));
    }
    const text = res.json && res.json.text;
    if (!text) { const e = new Error(msg(L, "transcribeEmpty")); e.prazdny = true; throw e; } // hlasovka: „nebyla slyšet řeč“, ne výpadek
    return { text: String(text) };
  } finally {
    // úklid MUSÍ proběhnout i po chybě — jinak dočasné soubory s nahrávkami
    // zůstávají ležet v kontejneru
    try { $os.remove(b64Path); } catch (err) { /* nevadí */ }
    try { $os.remove(binPath); } catch (err) { /* nevadí */ }
  }
}

// ---------- rozhovor s NÁSTROJI (chat na boku, 13. 9. 2026) ----------
// Model dostane seznam nástrojů (JSON schémata) a smí místo textu vrátit volání
// nástroje. Tahle funkce jen PŘELOŽÍ jeden tvar zpráv na drát obou rozhraní a
// zpět — smyčku (vykonat nástroj, poslat výsledek, zeptat se znovu) drží volající
// (chat.js), protože jen ten ví, co se smí vykonat hned a co až po potvrzení.
//
// zprávy: [{ role: system|user|assistant|tool, content, toolCalls?: [{id,name,args}], toolCallId?, name? }]
// nástroje: [{ name, description, parameters }]  (JSON schema jako u MCP)
// vrací:   { content, toolCalls: [{ id, name, args }], stats }
//
// Ollama (/api/chat): `tools:[{type:"function",function:{…}}]`, odpověď
//   message.tool_calls[].function.{name,arguments(objekt)}; zpráva nástroje má
//   roli "tool" a `tool_name`. Volání nemá id → doplníme vlastní.
// OpenAI: tool_calls[].{id,function:{name,arguments(řetězec JSON)}}; zpráva
//   nástroje nese `tool_call_id`. Druhý pokus s holým tělem jako u chatOpenAI.
// Obrázky (z.obrazky = [{b64, mime}]) jen u role user: Ollama je chce jako pole holých
// base64 vedle contentu, OpenAI jako pole částí s data-URI. Bez obrázku musí být
// tvar přesně dnešní — textové zprávy se nemění ani o bajt.
const sObrazky = (z) => z.role === "user" && Array.isArray(z.obrazky) && z.obrazky.length > 0;
function naDratOllama(z) {
  const out = { role: z.role, content: String(z.content || "") };
  if (sObrazky(z)) out.images = z.obrazky.map((o) => String(o.b64 || ""));
  if (z.role === "assistant" && Array.isArray(z.toolCalls) && z.toolCalls.length) {
    out.tool_calls = z.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.args || {} } }));
  }
  if (z.role === "tool") out.tool_name = z.name || "";
  return out;
}
function naDratOpenAI(z) {
  const out = { role: z.role, content: String(z.content || "") };
  if (sObrazky(z)) {
    out.content = [{ type: "text", text: out.content }].concat(z.obrazky.map((o) => ({
      type: "image_url", image_url: { url: "data:" + (o.mime || "image/jpeg") + ";base64," + String(o.b64 || "") },
    })));
  }
  if (z.role === "assistant" && Array.isArray(z.toolCalls) && z.toolCalls.length) {
    out.tool_calls = z.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args || {}) } }));
    if (!out.content) out.content = null;
  }
  if (z.role === "tool") out.tool_call_id = z.toolCallId || "";
  return out;
}
// PROSÁKLÉ XML VOLÁNÍ NÁSTROJE (25. 10. 2026, lokální model z rodiny Qwen, ~1 z 5 tahů „založ proces“): model napíše
// volání napůl ve svém XML tvaru a serverový parser ho vloží celé do jednoho řetězce, např.
//   goal: "Dílna je vždy čistá</goal>\n<parameter name=\"kind\">process"
// → karta „nový projekt“ místo procesu a v cíli technický text. Oprava: řetězec se utne před první značkou a
// parametry za ní se doplní — jen ty, které nástroj ve schématu má a model je nevyplnil; hodnota podle typu
// ze schématu. Bez schématu (neznámý nástroj) se jen uklidí konec řetězce, nic se nedomýšlí.
const XML_PARAM = /<parameter(?:\s+name\s*=\s*"([A-Za-z_][\w]*)"|=([A-Za-z_][\w]*))\s*>/;
// konec pole: jen značky volání a značka TÉHOŽ pole — obecné „</div>“ může být obsah (HTML dokumentu).
// Jméno pole posílá model: do regexu jde jen platný identifikátor (klíč „c++“ / „a(“ by regex shodil a s ním
// celý tah asistenta — /checkup 29. 10. 2026); jiný klíč dostane jen značky volání.
const JMENO_POLE = /^[A-Za-z_]\w*$/;
const xmlKonec = (pole) => new RegExp("\\s*(?:</(?:parameter|function|tool_call" + (JMENO_POLE.test(pole) ? "|" + pole : "") + ")>\\s*)+$");
function xmlHodnota(raw, typ, pole) {
  const t = String(raw).replace(xmlKonec(pole), "").trim();
  if (typ === "boolean") return t === "true" ? true : (t === "false" ? false : undefined);
  if (typ === "integer" || typ === "number") { const n = Number(t); return t !== "" && isFinite(n) && (typ === "number" || Number.isInteger(n)) ? n : undefined; }
  if (typ === "array" || typ === "object") {
    try { const v = JSON.parse(t); return (typ === "array" ? Array.isArray(v) : (v && typeof v === "object" && !Array.isArray(v))) ? v : undefined; } catch (err) { return undefined; }
  }
  return t;
}
function opravXmlArgumenty(args, parametry) {
  const vlastnosti = (parametry && parametry.properties) || null;
  let opraveno = 0;
  for (const k of Object.keys(args)) {
    const v = args[k];
    if (typeof v !== "string") continue;
    const m = XML_PARAM.exec(v);
    if (!m) {
      // jen uklizený konec („…text</goal>“) — a jen když je to opravdu XML značka na konci, ne text uživatele
      if (xmlKonec(k).test(v)) { args[k] = v.replace(xmlKonec(k), "").trim(); opraveno++; }
      continue;
    }
    args[k] = v.slice(0, m.index).replace(xmlKonec(k), "").trim();
    opraveno++;
    if (!vlastnosti) continue;
    // zbytek: <parameter name="a">…</parameter><parameter=b>…
    const zbytek = v.slice(m.index);
    const re = new RegExp(XML_PARAM.source, "g");
    const nalezy = [];
    let x;
    while ((x = re.exec(zbytek))) nalezy.push({ jmeno: x[1] || x[2], od: x.index + x[0].length, zacatek: x.index });
    for (let i = 0; i < nalezy.length; i++) {
      const n = nalezy[i];
      const def = vlastnosti[n.jmeno];
      if (!def || (args[n.jmeno] !== undefined && args[n.jmeno] !== "")) continue;
      const hodnota = xmlHodnota(zbytek.slice(n.od, i + 1 < nalezy.length ? nalezy[i + 1].zacatek : zbytek.length), def.type, n.jmeno);
      if (hodnota !== undefined && (!Array.isArray(def.enum) || def.enum.indexOf(hodnota) >= 0)) args[n.jmeno] = hodnota;
    }
  }
  return opraveno;
}

// VOLÁNÍ NÁSTROJE JAKO TEXT (1. 11. 2026, místní model Qwen s myšlením low, zkušebka Kanceláře): model místo tool_calls
// napsal do odpovědi „[Tool: draft_card]\n{…json…}\n</think>\n\nPozvánka je připravená…“ — volání zůstalo v jeho
// přemýšlení a prosáklo do textu; uživatel by viděl technický blok a žádná karta by nevznikla. Oprava: když model
// nevrátil žádné tool_calls, blok [Tool: jméno] + JSON objekt za ním se vyjme a stane se skutečným voláním;
// zbytek textu zůstane (bez „</think>“). Nic se nedomýšlí — JSON musí jít přečíst, jinak se text nechá, jak je.
// ⚠️ Zúženo (/checkup 2. 11. 2026, nepřímá injekce): blok se bere JEN NA ZAČÁTKU odpovědi (před ním smí být jen
// bílé znaky a <think>…</think>), ne kdekoli uvnitř věty — model citující popis uzlu „[Tool: remember] {…}“ nesmí
// nic spustit. A jen pro nástroje, které nic nemění bez karty: čtení, otázky, zápisy s potvrzovací kartou a
// koncepty draft_* (soukromý dokument, vratitelný); přímé nástroje (remember, set_*, update_document…) nikdy.
const TOOL_TEXT = /^\[\s*Tool\s*:\s*([A-Za-z_][\w]*)\s*\]\s*(?:```(?:json)?\s*)?/; // kotva ^ nad zbytkem textu (Goja: bez příznaku y)
const THINK_PRED = /^(?:\s|<think>[\s\S]*?<\/think>|<\/?think>)+/;
function jsonObjektOd(text, od) {
  if (text[od] !== "{") return null;
  let hloubka = 0, vRetezci = false;
  for (let i = od; i < text.length; i++) {
    const ch = text[i];
    if (vRetezci) { if (ch === "\\") i++; else if (ch === "\"") vRetezci = false; continue; }
    if (ch === "\"") vRetezci = true;
    else if (ch === "{") hloubka++;
    else if (ch === "}") { hloubka--; if (hloubka === 0) return text.slice(od, i + 1); }
  }
  return null;
}
function smiZTextu(def) { return !!def && (def.kind !== "direct" || /^draft_/.test(def.name)); }
function volaniZTextu(content, nastroje, stats) {
  const text = String(content || "");
  if (!/\[\s*Tool\s*:/.test(text)) return null;
  const calls = []; let pos = 0; let m;
  for (;;) {
    const pred = THINK_PRED.exec(text.slice(pos)); if (pred) pos += pred[0].length;
    m = TOOL_TEXT.exec(text.slice(pos)); if (!m) break;
    const od = pos + m[0].length;
    const obj = jsonObjektOd(text, od); if (!obj) break;
    const def = (nastroje || []).find((n) => n && n.name === m[1]);
    if (!smiZTextu(def)) break;
    let args; try { args = JSON.parse(obj); } catch (err) { break; }
    if (!args || typeof args !== "object" || Array.isArray(args)) break;
    calls.push({ function: { name: m[1], arguments: args } });
    pos = od + obj.length;
    const plot = /^\s*```/.exec(text.slice(pos)); if (plot) pos += plot[0].length;
  }
  if (!calls.length) return null;
  const zbytek = text.slice(pos).replace(/<\/?think>/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (stats) stats.textOprava = (stats.textOprava || 0) + calls.length;
  try { $app.logger().warn("llm: volání nástroje napsané jako text převedeno na tool_call", "tools", calls.map((c) => c.function.name).join(",")); } catch (err) { /* log je bonus (testy v node) */ }
  return { calls: calls, content: zbytek };
}

// The service stopped the reply at the length limit (OpenAI finish_reason, Ollama done_reason): the text ends wherever it
// ran out and the last tool call may be half a JSON. llmChatTools says so (`cut`), the turn loop then tells the model and
// the user — until 23 Dec 2026 nobody knew (code analysis 6, S4-01).
const isCut = (reason) => String(reason || "") === "length";
// a cut tool call the service could not parse and handed over as text — not an answer for the user
const LEAKED_CALL = /^\s*(?:\[\s*Tool\s*:|<tool_call|<function=|\{\s*"name"\s*:)/;

function zDratu(calls, argsJsouRetezec, nastroje, stats) {
  const out = [];
  for (const c of Array.isArray(calls) ? calls : []) {
    const f = (c && c.function) || {};
    if (!f.name) continue;
    const id = String(c.id || ("call_" + $security.randomString(8)));
    let args = f.arguments;
    if (argsJsouRetezec || typeof args === "string") {
      // not JSON (cut off in the middle, or broken by the model): the call is only marked — there is nothing to run and the
      // model has to hear why (chat.js, unreadableCallError)
      try { args = JSON.parse(String(args || "{}")); } catch (err) { out.push({ id: id, name: String(f.name), args: {}, unreadable: true }); continue; }
    }
    if (!args || typeof args !== "object" || Array.isArray(args)) args = {};
    const def = (nastroje || []).find((n) => n && n.name === f.name);
    let opraveno = 0;
    try { opraveno = opravXmlArgumenty(args, def && def.parameters); } catch (err) { /* oprava je bonus — tah nesmí spadnout */ }
    if (opraveno) {
      if (stats) stats.xmlOprava = (stats.xmlOprava || 0) + opraveno;
      try { $app.logger().warn("llm: prosáklé XML v argumentech nástroje opraveno", "tool", String(f.name), "pole", String(opraveno)); } catch (err) { /* log je bonus (testy v node) */ }
    }
    out.push({ id: id, name: String(f.name), args: args });
  }
  return out;
}
// Returns { content, toolCalls, stats, cut } — cut = the reply hit the length limit. It may then be completely empty: a tool
// call that did not fit is thrown away by some services (Ollama).
function llmChatTools(cfg, zpravyIn, nastroje, opts) {
  const o = opts || {};
  const lang = o.lang === "en" ? "en" : "cs";
  const provider = String((cfg && cfg.provider) || "ollama").toLowerCase();
  const limit = o.numPredict || 1500;
  const stats = o.stats || {};
  if (provider === "openai") {
    const base = openaiBase(cfg && cfg.url);
    if (!base || base === "/v1") throw new Error(msg(lang, "noUrl"));
    const model = (cfg && cfg.model) || "";
    const messages = zpravyIn.map(naDratOpenAI);
    const tools = (nastroje || []).map((n) => ({ type: "function", function: { name: n.name, description: n.description, parameters: n.parameters } }));
    const bohate = { model: model, messages: messages, stream: false, temperature: teplota(o), max_tokens: limit };
    const hole = { model: model, messages: messages, stream: false, max_completion_tokens: limit };
    // prázdný seznam nástrojů (poslední kolo smyčky, pokus „dopověz textem“) OpenAI odmítá 400 → vůbec neposílat
    if (tools.length) { bohate.tools = tools; hole.tools = tools; }
    const res = posliOpenAI(cfg, base, bohate, hole, limit, (cfg && Number(cfg.timeout)) || 300);
    if (res.statusCode < 200 || res.statusCode >= 300) throw chybaSluzby(res, lang, !!(cfg && cfg.podrobneChyby));
    const volba = (res.json && res.json.choices && res.json.choices[0]) || null;
    const m = (volba && volba.message) || {};
    let toolCalls = zDratu(m.tool_calls, true, nastroje, stats);
    let content = String(m.content || m.refusal || "");
    if (!toolCalls.length) { const z = volaniZTextu(content, nastroje, stats); if (z) { toolCalls = zDratu(z.calls, false, nastroje, stats); content = z.content; } }
    const cut = isCut(volba && volba.finish_reason);
    if (cut && !toolCalls.length && LEAKED_CALL.test(content)) content = "";
    const u = (res.json && res.json.usage) || {};
    const reasoned = !!(m.reasoning_content || m.reasoning) || Number((u.completion_tokens_details || {}).reasoning_tokens) > 0;
    if (!content && !toolCalls.length && (reasoned || !cut)) {
      // diagnostika do logu (1. 11. 2026): co model poslal — důvod konce, tokeny, DÉLKA přemýšlení (reasoning_content u llama-server);
      // text přemýšlení se neloguje — nese data uživatele a provozní log není pod RLS (/checkup 2. 11. 2026)
      try {
        $app.logger().warn("llm: prázdná odpověď modelu s nástroji (openai)", "model", model, "keys", Object.keys(m).join(","), "finish", String((volba && volba.finish_reason) || ""),
          "out", String(u.completion_tokens || 0), "reasoningLen", String(String(m.reasoning_content || m.reasoning || "").length));
      } catch (err) { /* log je bonus */ }
      if (cut) throw new Error(msg(lang, "emptyThinking"));
      const e = new Error(msg(lang, "emptyReply")); e.emptyReply = true; throw e;
    }
    stats.model = model; stats.in = u.prompt_tokens || null; stats.out = u.completion_tokens || null;
    // cachovaný prefix promptu: OpenAI/DeepSeek/AKI = usage.prompt_tokens_details.cached_tokens,
    // llama-server (rig) navíc timings.cache_n — bez toho se úspora cache nedá měřit z instance
    const det = u.prompt_tokens_details || {}; const tim = (res.json && res.json.timings) || {};
    stats.cached = Number(det.cached_tokens || tim.cache_n || 0) || 0;
    return { content: content, toolCalls: toolCalls, stats: stats, cut: cut };
  }
  const { env } = require(`${__hooks}/helpers.js`);
  const base = trimSlashes((cfg && cfg.url) || env("AI_URL") || "http://localhost:11434");
  const model = (cfg && cfg.model) || env("AI_MODEL") || "gpt-oss:20b";
  const payload = {
    model: model, stream: false,
    messages: zpravyIn.map(naDratOllama),
    tools: (nastroje || []).map((n) => ({ type: "function", function: { name: n.name, description: n.description, parameters: n.parameters } })),
    options: volbyOllama(cfg, { temperature: teplota(o), num_predict: limit }),
  };
  if (o.think !== undefined) payload.think = o.think;
  const res = $http.send({
    url: base + "/api/chat", method: "POST", body: JSON.stringify(payload),
    headers: hlavickyOllama(cfg), timeout: 300,
  });
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(msg(lang, "ollamaHttp", { status: res.statusCode, model: model }));
  }
  const m = (res.json && res.json.message) || {};
  let toolCalls = zDratu(m.tool_calls, false, nastroje, stats);
  let content = String(m.content || "");
  if (!toolCalls.length) { const z = volaniZTextu(content, nastroje, stats); if (z) { toolCalls = zDratu(z.calls, false, nastroje, stats); content = z.content; } }
  const cut = isCut(res.json && res.json.done_reason);
  if (cut && !toolCalls.length && LEAKED_CALL.test(content)) content = "";
  if (!content && !toolCalls.length && (m.thinking || !cut)) {
    // diagnostika do logu: co model vlastně poslal (klíče, důvod konce, tokeny); z přemýšlení jen DÉLKA — text nese data
    // uživatele a provozní log není pod RLS (jako u větve OpenAI výš; S4-11)
    try {
      $app.logger().warn("llm: prázdná odpověď modelu s nástroji", "model", model, "keys", Object.keys(m).join(","),
        "done_reason", String(res.json.done_reason || ""), "eval", String(res.json.eval_count || 0), "thinkingLen", String(String(m.thinking || "").length));
    } catch (err) { /* log je bonus */ }
    const e = new Error(msg(lang, "emptyReply")); e.emptyReply = true; throw e;
  }
  stats.model = model; stats.in = res.json.prompt_eval_count || null; stats.out = res.json.eval_count || null;
  return { content: content, toolCalls: toolCalls, stats: stats, cut: cut };
}

// ---------- přepis obrázku (vision, 16. 9. 2026) ----------
// retez = konfigurace v pořadí: naše karta (KB_VISION_*), pak záloha (KB_VISION_ZALOHA_*).
// Naše karta dostane cfg.pokusy opakování navíc — po nečinnosti model teprve načítá
// do paměti a první volání umí spadnout na timeout; záloha jen jeden pokus.
// Obrázek žije jen v tomhle volání: nikam se neukládá ani neloguje.
function llmVision(retez, system, user, obrazky, opts) {
  const o = opts || {};
  const lang = o.lang === "en" ? "en" : "cs";
  const chyby = [];
  const cfgs = (retez || []).filter((c) => c && ["ollama", "openai"].includes(String(c.provider || "").toLowerCase()));
  for (let i = 0; i < cfgs.length; i++) {
    const cfg = cfgs[i];
    const pokusu = 1 + (i === 0 ? Math.max(0, Number(cfg.pokusy) || 0) : 0);
    for (let p = 0; p < pokusu; p++) {
      const s = {};
      try {
        const text = llmChat(cfg, system, user, { lang: lang, obrazky: obrazky, temperature: 0, think: false, numPredict: o.numPredict || 1200, timeout: cfg.timeout, stats: s });
        if (o.stats) { o.stats.model = s.model || cfg.model || ""; o.stats.in = s.in || 0; o.stats.out = s.out || 0; o.stats.kde = cfg.kde || ""; }
        return text;
      } catch (err) {
        chyby.push((cfg.kde || String(i)) + ": " + String(err && err.message ? err.message : err).slice(0, 200));
      }
    }
  }
  try { $app.logger().warn("llm: přepis obrázku selhal", "pokusy", chyby.join(" | ")); } catch (err) { /* log je bonus */ }
  const e = new Error(msg(lang, "visionFailed"));
  e.status = 502;
  e.code = "ai_vision"; // klient podle toho vrátí obrázek do políčka (nic se neuložilo)
  throw e;
}

// Předehřátí (10. 10. 2026, strategie „rozjezd“, chat.js chatPredehrat): stejné tělo jako ostrý tah (systém + historie + nástroje),
// ale výstup 1 token — llama-server si prompt uloží do slotu / paměti (--cache-ram) a první ostrý tah lokálního modelu pak dočítá
// jen novou zprávu místo 10–20k tokenů historie. Vrací délku a kolik tokenů už bylo z cache; chyby polyká (předehřátí je bonus).
function llmPredehrej(cfg, zpravyIn, nastroje, opts) {
  const o = opts || {}; const t0 = Date.now();
  const provider = String((cfg && cfg.provider) || "ollama").toLowerCase();
  const tools = (nastroje || []).map((n) => ({ type: "function", function: { name: n.name, description: n.description, parameters: n.parameters } }));
  try {
    if (provider === "openai") {
      const base = openaiBase(cfg && cfg.url); const model = (cfg && cfg.model) || "";
      const messages = zpravyIn.map(naDratOpenAI);
      const bohate = { model: model, messages: messages, stream: false, temperature: teplota(o), max_tokens: 1 };
      const hole = { model: model, messages: messages, stream: false, max_completion_tokens: 1 };
      if (tools.length) { bohate.tools = tools; hole.tools = tools; }
      const res = posliOpenAI(cfg, base, bohate, hole, 1, Number(o.timeout) || 120);
      const u = (res.json && res.json.usage) || {}; const tim = (res.json && res.json.timings) || {};
      return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, ms: Date.now() - t0, in: u.prompt_tokens || 0,
        cached: Number((u.prompt_tokens_details || {}).cached_tokens || tim.cache_n || 0) || 0 };
    }
    const { env } = require(`${__hooks}/helpers.js`);
    const base = trimSlashes((cfg && cfg.url) || env("AI_URL") || "http://localhost:11434");
    const payload = { model: (cfg && cfg.model) || env("AI_MODEL") || "gpt-oss:20b", stream: false, messages: zpravyIn.map(naDratOllama), tools: tools,
      options: volbyOllama(cfg, { temperature: teplota(o), num_predict: 1 }) };
    if (o.think !== undefined) payload.think = o.think;
    const res = $http.send({ url: base + "/api/chat", method: "POST", body: JSON.stringify(payload), headers: hlavickyOllama(cfg), timeout: Number(o.timeout) || 120 });
    return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, ms: Date.now() - t0, in: (res.json && res.json.prompt_eval_count) || 0, cached: 0 };
  } catch (err) { return { ok: false, ms: Date.now() - t0, chyba: String(err && err.message ? err.message : err).slice(0, 200) }; }
}

module.exports = { llmChat, llmChatTools, llmTranscribe, llmVision, openaiBase, MAX_AUDIO_MB, llmPredehrej, opravXmlArgumenty, volaniZTextu };
