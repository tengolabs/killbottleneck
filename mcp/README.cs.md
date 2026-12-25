# killbottleneck-mcp — MCP server pro killBottleneck

[English](README.md) | **Česky**

Tenký [MCP](https://modelcontextprotocol.io) server (stdio): připojí AI asistenta
(Claude Desktop, Claude Code, …) k vaší killBottleneck instanci. Žádná další služba —
běží lokálně u asistenta a jeho požadavky předává přes HTTP(S) s vaším API klíčem
na vlastní MCP adresu instance (`/mcp`).

Vlastní nástroje nemá: dostanete vždycky ty, které má verze vaší instance, a balíček
s ní nemusíte aktualizovat (instance v0.18 a novější).

> **Instance na HTTPS doméně?** Pak nepotřebujete ani tento lokální server —
> každá instance vystavuje MCP rovnou na `https://VASE-DOMENA/mcp` (Streamable
> HTTP, stejné nástroje, stejný API klíč). Viz „Vzdálené připojení" níže.

## Nejrychleji: jeden řádek do agenta

Aplikace po prvním přihlášení (a kdykoli v menu u jména → **Připojit AI agenta**) ukáže
řádek `Nastav mi killBottleneck: stáhni si a postupuj podle tohoto návodu https://VASE-DOMENA/agent-setup.md`
(v jazyce uživatele — agent pak odpovídá česky; anglická appka ukáže anglický řádek).
Vložíte ho do Claude Code / Codexu / Cursoru, agent si návod z instance stáhne, zaregistruje
vzdálený MCP (`/mcp`) a požádá vás o přihlášení v prohlížeči (OAuth) — žádný klíč se nikam
neopisuje. Návod (anglicky) vystavuje každá instance sama na `/agent-setup.md`.

## Instalace

Nic — balíček je na npm (`killbottleneck-mcp`) a v MCP Registry
(`com.killbottleneck/killbottleneck`); `npx -y killbottleneck-mcp` si ho stáhne sám. Z repozitáře
(stroj bez internetu): `cd mcp && npm install` a `node /cesta/mcp/index.js`.
Aplikace hotový příkaz `claude mcp add …` ukáže v dialogu **API klíče**.

## Konfigurace (env)

| Proměnná | Význam |
|---|---|
| `KB_URL` | adresa instance, např. `https://firma.killbottleneck.com` nebo `http://192.168.1.10:8090` |
| `KB_API_KEY` | API klíč `kb_user_…` — vydáte v aplikaci: uživatelské menu → **API klíče**. Pro zápis musí mít scope **Čtení i zápis**. |

Klíč patří jen do env (ne do argumentů — ty jsou vidět v `ps`). Token se v aplikaci
zobrazí jen jednou; klíč jde kdykoli rotovat nebo zrušit a lze mu nastavit expiraci.

## Registrace u asistenta

**Claude Code:**
```bash
claude mcp add killbottleneck \
  -e KB_URL=http://192.168.1.10:8090 \
  -e KB_API_KEY=kb_user_... \
  -- npx -y killbottleneck-mcp
```

**Docker** (bez Node.js na stroji):
```bash
docker build -t killbottleneck-mcp ./mcp     # z kořene repozitáře
docker run -i --rm -e KB_URL=https://firma.killbottleneck.com -e KB_API_KEY=kb_user_... killbottleneck-mcp
```
`-i` je povinné — MCP mluví po standardním vstupu a výstupu.

**Claude Desktop** — do `claude_desktop_config.json`:
```json
{
  "mcpServers": {
    "killbottleneck": {
      "command": "npx",
      "args": ["-y", "killbottleneck-mcp"],
      "env": {
        "KB_URL": "http://192.168.1.10:8090",
        "KB_API_KEY": "kb_user_..."
      }
    }
  }
}
```

## Vzdálené připojení (bez lokálního serveru)

Každá instance vystavuje MCP i přímo na **`/mcp`** (Streamable HTTP, stateless,
stejných 39 nástrojů, stejné API klíče). Hodí se pro instanci na veřejné HTTPS
doméně — asistent se připojí odkudkoli, bez instalace čehokoli lokálně.

**Claude Code:**
```bash
claude mcp add killbottleneck --transport http https://firma.killbottleneck.com/mcp \
  --header "Authorization: Bearer kb_user_..."
```

**Claude Desktop** (mluví se vzdálenými servery přes `mcp-remote`):
```json
{
  "mcpServers": {
    "killbottleneck": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://firma.killbottleneck.com/mcp",
               "--header", "Authorization: Bearer ${KB_API_KEY}"],
      "env": { "KB_API_KEY": "kb_user_..." }
    }
  }
}
```

Poznámky: endpoint přijímá jen `POST` (žádné SSE streamování), autentizace je
Bearer API klíčem — platí stejné scope, rate-limity i audit jako pro REST API.
Konektory na claude.ai (web): přidejte custom konektor s adresou
`https://firma.killbottleneck.com/mcp` — instance umí OAuth (registrace klienta,
PKCE), claude.ai vás provede přihlášením a schválením přístupu; vydaný token
pak vidíte a rušíte v aplikaci pod „API klíče".

## Nástroje

| Nástroj | Co dělá |
|---|---|
| `list_maps` | seznam map (i archivovaných přes `archived=true`) |
| `get_map` | mapa jako odsazený strom s id uzlů, stavy, termíny a lidmi |
| `create_map` | nová mapa z osnovy (vrchol + vnořené uzly, layout automaticky) |
| `add_nodes` | přidání podstromu pod uzel (⚠️ přepočítá layout celé mapy) |
| `update_node` | název/stav/popis/termín/osoba/čekání-na-podstrom jednoho uzlu |
| `delete_node` | smaže uzel VČETNĚ podstromu (vrchol nejde; celé mapy přes API nejdou) |
| `create_rule` | nové automatizační pravidlo mapy (spouštěč, podmínky, akce) — jen editoři mapy |
| `list_rules` | pravidla mapy (jen editoři) |
| `update_rule` | úprava/zapnutí/vypnutí pravidla |
| `delete_rule` | smazání pravidla |
| `list_rule_runs` | log běhů pravidel mapy (co, kdy, s jakým výsledkem) |
| `list_rule_templates` | šablony pravidel instance |
| `save_rule_template` | uložení pravidla jako šablony |
| `delete_rule_template` | smazání šablony (autor nebo admin) |
| `get_org_structure` | organizační struktura: pozice a funkce s držiteli a zástupci (jen čtení) |
| `list_people` | lidé instance (členové + viditelné externí kontakty) — platné hodnoty `owner`; neznámý e-mail server odmítne |
| `create_events` | více událostí naráz (rozvrh přednášek, plán školení) — vše nebo nic, duplicitní (stejný název, den a čas) se přeskočí a nahlásí |
| `create_event` | událost v kalendáři (schůzka, zubař) s časem, pozvanými členy a připomínkou — NENÍ úkol, do mapy nepatří; `calendar` ji dá do sdíleného kalendáře (firemní akce, rezervace místnosti s `end_time`, dovolená s `end_day`) |
| `update_event` | úprava události (vlastní, ve sdíleném kalendáři jako správce/manažer, vlastní nepřítomnost) |
| `delete_event` | smazání události; pozvaný se jí místo toho jen odhlásí |
| `list_events` | události, které vlastník klíče vidí (vlastní, pozvané i všechny ze sdílených kalendářů) v rozsahu dní; `calendar` = jen jeden kalendář |
| `list_calendars` | sdílené kalendáře instance: firemní (shared), místnosti a zdroje (resource), nepřítomnosti (absence) |
| `create_calendar` | nový sdílený kalendář — jen správce/manažer; `visibility`/`members` = jen pro vybrané |
| `delete_calendar` | smazání sdíleného kalendáře i s událostmi — jen správce/manažer, nejde vrátit |
| `who_is_away` | kdo je kdy pryč (nepřítomnosti) v rozsahu dní, výchozí dnes…+14 |
| `create_reminder` | časová připomínka k uzlu relativně k termínu (den před v HH:MM); termín nemění, jedna na uzel |
| `list_reminders` | připomínky vlastníka klíče od nejbližší; `map_id` = jen jeden projekt |
| `delete_reminder` | zruší připomínku u uzlu; uzel i termín zůstanou |
| `get_portfolio` | pohled shora jako stránka Organizace: projekty s % hotovo, po termínu, nehýbe se, lidé, změny za 7 dní — nad týmovými a sdílenými mapami, které vlastník klíče vidí |
| `my_day` | vlastní den vlastníka klíče jako panel Můj den: po termínu, dnes, zítra, tento týden, co někoho blokuje, práce zadaná druhým, hotovo dnes, dnešní události a kdo je pryč — s id mapy a uzlu |
| `search` | slova napříč projekty vlastníka (názvy, čísla `#12`, názvy kroků, popisy, řešitelé; bez diakritiky, shoda podle kmene); `scope` active / archived / all |
| `list_pages` | stránky vlastníka klíče (jednosouborové HTML artefakty od asistenta/agenta): id, název, stav, velikost, veřejný odkaz, viditelnost pro tým |
| `get_page` | jedna stránka: metadata + celé HTML (přečíst před `update_page`) |
| `create_page` | nová stránka z KOMPLETNÍHO jednosouborového HTML (inline CSS/JS, knihovny jen z https CDN; limit velikosti instance, typicky 300 kB); `team_visible` ukáže všem členům |
| `update_page` | nahradí HTML a/nebo název stránky — posílá se CELÝ nový dokument, předchozí verze zůstává k obnovení |
| `share_page` | sdílení stránky: `link_on`/`link_off`/`link_new` (veřejný odkaz), `team_on`/`team_off` (celá organizace), `user_on`/`user_off` (jeden člen přes `email`) |
| `delete_page` | smaže stránku nenávratně |
| `generate_image` | obrázek (ilustrace, banner, hlavička, plakát) obrazovým modelem instance — vrátí veřejný odkaz na JPEG; `prompt` anglicky bez textu, čitelný nápis jen přes `text`; formáty square/banner/header/portrait/landscape; stojí AI kredity jako zpráva asistentovi |

**Úkol = uzel s řešitelem (`owner`) nebo termínem** — žádný samostatný úkolový
záznam neexistuje. Novou práci zakládejte přes `add_nodes`, odbavujte přes
`update_node` → `status: done`. (Dřívější nástroje `list_tasks`/`add_task`/
`update_task` byly ve v0.34 odstraněny; serverové rozhraní `/v1/tasks` vrací 410.)

## Chování a limity

- Klíč **jedná za svého majitele** (parita s aplikací): vidí vlastní, týmové i
  sdílené mapy a zapisuje podle úrovně (`edit`/vlastní zapisuje vše; `work` i
  `read` mění jen stav vlastních uzlů — jako odškrtnutí v aplikaci); `list_maps`/`get_map` úroveň
  vrací jako `access`. Roli nečte — cizí soukromé i cizí veřejné mapy jsou 404.
  Administraci, nastavení AI ani uživatele klíč neotevře nikdy.
- Přiřazení řešitele přes API mu mapu automaticky nasdílí jako spolupracovníkovi
  (stejně jako v aplikaci), aby práci viděl v Můj den — jen když vlastník klíče smí
  sdílet (vlastník mapy / jmenovaný editor); odpověď nese `shared`. Pravidla a jejich
  log vidí jen editoři mapy.
- Výstupy nástrojů jsou anglicky (LLM jim rozumí vždy); chybové hlášky serveru
  chodí v jazyce vlastníka klíče.
- Rate-limit na klíč: 120 čtení + 30 zápisů za minutu; max 200 uzlů na volání;
  tělo požadavku max 2 MB; max 20 klíčů na účet.
- Obrana proti prompt injection: výstupy s uživatelským obsahem jsou uvozené
  upozorněním, že jde o DATA, ne instrukce (názvy úkolů může psát i kolega).
- Souběžné úpravy: každý zápis vychází z čerstvé verze mapy, kterou si instance sama
  načte; co mezitím změnil někdo jiný, zůstane. Když se oba zápisy potkají ve stejné
  chvíli, dostane asistent konflikt s aktuálním stromem a úpravu nad ním zopakuje.
- Notifikace (přiřazení úkolu-uzlu, odblokování čekajícího uzlu) fungují stejně
  jako z aplikace.

## Licence

MIT — viz [`LICENSE`](LICENSE). Jméno a logo killBottleneck nejsou součástí licence ([`../TRADEMARKS.md`](../TRADEMARKS.md)).
