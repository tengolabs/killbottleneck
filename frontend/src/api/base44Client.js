import { serverReason } from '@/lib/serverReason';
import i18next from 'i18next';

// Adapter se stejným rozhraním jako @base44/sdk klient, ale nad lokálním
// PocketBase. Komponenty tak zůstávají beze změny (import { base44 } zůstává).
//
// Mapování polí Base44 ↔ PocketBase:
//   created_by_id ↔ owner · created_by ↔ owner_email
//   created_date ↔ created · updated_date ↔ updated
//   Comment.goalmap_id ↔ goalmap · LoginLog.user_id ↔ user
//   Task.map_id ↔ map · Task.parent_id ↔ parent · TaskComment.task_id ↔ task
import { pb, signInChangedElsewhere } from './pb';
import { smazKliceAsistenta } from '@/lib/storageKeys';
import { leavingApp } from '@/lib/backLayers';

const COLLECTIONS = {
  GoalMap: 'goalmaps',
  Comment: 'comments',
  Template: 'templates',
  User: 'users',
  LoginLog: 'loginlogs',
  BufferNode: 'buffer_nodes',
  Task: 'tasks',
  TaskComment: 'task_comments',
  Notification: 'notifications',
  DailySummary: 'daily_summaries',
  Client: 'clients',
  TimeEntry: 'time_entries',
  AgentRun: 'agent_runs',
  NodeFile: 'node_files',
  ExternalContact: 'external_contacts',
};

// přejmenování polí DTO → PB (relace mají v PB kratší jména)
const FIELD_MAP = {
  Comment: { goalmap_id: 'goalmap' },
  Task: { map_id: 'map', parent_id: 'parent' },
  TaskComment: { task_id: 'task' },
  Notification: { task_id: 'task', map_id: 'map' },
  GoalMap: { client_id: 'client' },
  TimeEntry: { map_id: 'map', task_id: 'task', client_id: 'client' },
  AgentRun: { map_id: 'map' },
  NodeFile: { map_id: 'map' },
};

const mapSort = (sort) => sort
  ? sort.replace('created_date', 'created').replace('updated_date', 'updated')
  : undefined;

const toDto = (name, r) => {
  if (!r) return r;
  const base = { id: r.id, created_date: r.created, updated_date: r.updated };
  switch (name) {
    case 'GoalMap':
      return {
        ...base,
        title: r.title,
        description: r.description,
        nodes: r.nodes || [],
        edges: r.edges || [],
        shared_with: r.shared_with || [],
        shared_with_edit: r.shared_with_edit || [],
        shared_with_work: r.shared_with_work || [],
        is_public: !!r.is_public,
        team_access: r.team_access || '',
        color: r.color || '',
        series: r.series || '',
        series_number: r.series_number || 0,
        series_title: r.series_title || '',
        series_year: r.series_year || 0,
        project_number: r.project_number || 0, // číslo projektu (#12), server-spravované; 0 = bez čísla (org mapa)
        archived: !!r.archived,
        archived_at: r.archived_at || '',
        client_id: r.client || '',
        kind: r.kind || '', // '' běžná mapa | 'org' organizační struktura
        created_by_id: r.owner,
        created_by: r.owner_email,
      };
    case 'Comment':
      return { ...base, goalmap_id: r.goalmap, node_id: r.node_id, text: r.text, author_email: r.author_email };
    case 'User':
      return {
        ...base,
        email: r.email,
        full_name: r.full_name,
        name: r.name || '',
        role: r.role,
        language: r.language || '',
        is_ai_manager: !!r.is_ai_manager,
        is_org_manager: !!r.is_org_manager,
        deputy: r.deputy || '',
        notify_prefs: r.notify_prefs || {},
        notify_email_mode: r.notify_email_mode || '',
        skin_id: r.skin_id || '',
        skin_rotace: !!r.skin_rotace,
        align_lock: r.align_lock || '',
        skin_custom: r.skin_custom || null,
        focus: r.focus || null,
        agent_setup_seen: !!r.agent_setup_seen,
        // návratové e-maily: bez tohoto řádku by přepínač v Nastavení notifikací
        // četl undefined → vždy „zapnuto“ a po vypnutí by se vracel (klik-test 24. 10. 2026)
        navrat: r.navrat || null,
        // the same trap for the morning summary and the weekly overview (staging 9 Dec 2026): without these
        // lines both switches showed a constant state and the summary could not be turned off in Settings
        sumar_email: !!r.sumar_email,
        weekly_email_off: !!r.weekly_email_off,
        // the view the person works in: '' (as before) | 'base' (Everyday) | 'full' — lib/liteMode.js resolveLevel
        ui_level: r.ui_level || '',
      };
    case 'LoginLog':
      return { ...base, user_id: r.user, email: r.email };
    case 'BufferNode':
      return { ...base, title: r.title, description: r.description, color: r.color, deadline: r.deadline, planned_on: r.planned_on || '', created_by_id: r.owner };
    case 'Task':
      return {
        ...base,
        title: r.title,
        description: r.description,
        status: r.status,
        deadline: r.deadline,
        // „kdy to chci řešit" — YYYY-MM-DD; NENÍ to termín (ten se mění vědomě)
        planned_on: r.planned_on || '',
        assignee_email: r.assignee_email,
        map_id: r.map || '',
        node_id: r.node_id,
        parent_id: r.parent || '',
        sort_order: r.sort_order || 0,
        created_by_id: r.owner,
        created_by: r.owner_email,
      };
    case 'TaskComment':
      return { ...base, task_id: r.task, text: r.text, author_email: r.author_email };
    case 'Notification':
      // `extra` (asistent z pravidla, pozvat= ze žádosti správci) dřív DTO zahazoval →
      // notifyTarget větve na n.extra byly v živé appce mrtvé (nález /checkup 14. 10. 2026)
      return { ...base, type: r.type, text: r.text, read: !!r.read, task_id: r.task || '', map_id: r.map || '', node_id: r.node_id || '', event_id: r.event_id || '', extra: (r.extra && typeof r.extra === 'object') ? r.extra : null };
    case 'AgentRun':
      // token_hash ani secret se sem NIKDY nedostanou — server je v kolekci drží,
      // ale DTO je whitelist a běžný klient je k ničemu nepotřebuje
      return {
        ...base,
        agent_name: r.agent_name || '',
        map_id: r.map || '',
        node_id: r.node_id || '',
        node_title: r.node_title || '',
        status: r.status,
        request: r.request || '',
        result: r.result || '',
        started: r.started || '',
        finished: r.finished || '',
        triggered_by: r.triggered_by || '',
      };
    case 'NodeFile':
      return {
        ...base,
        map_id: r.map || '',
        node_id: r.node_id || '',
        file: r.file || '',
        url: r.url || '',          // příloha může být odkaz místo souboru
        name: r.name || r.file || r.url || '',
        size: r.size || 0,
        created_by_id: r.owner,
        created_by: r.owner_email,
      };
    case 'DailySummary':
      return { ...base, date: r.date, text: r.text, provider: r.provider || '' };
    case 'Client':
      return { ...base, name: r.name, color: r.color || '', note: r.note || '', address: r.address || '', ico: r.ico || '', dic: r.dic || '', email: r.email || '', currency: r.currency || '', created_by_id: r.owner, created_by: r.owner_email };
    case 'ExternalContact':
      return { ...base, name: r.name, note: r.note || '', email: r.email || '', private: !!r.private, created_by_id: r.owner, created_by: r.owner_email };
    case 'TimeEntry':
      return {
        ...base,
        map_id: r.map || '',
        task_id: r.task || '',
        node_id: r.node_id || '',
        client_id: r.client || '',
        label: r.label || '',
        started: r.started,
        ended: r.ended || '',
        duration_min: r.duration_min || 0,
        note: r.note || '',
        created_by_id: r.owner,
        created_by: r.owner_email,
      };
    default: // Template aj. — pole 1:1
      return { ...base, ...r };
  }
};

const toPayload = (name, data) => {
  const d = { ...data };
  delete d.id; delete d.created_date; delete d.updated_date;
  delete d.created_by_id; delete d.created_by;
  for (const [from, to] of Object.entries(FIELD_MAP[name] || {})) {
    if (d[from] !== undefined) {
      d[to] = d[from];
      delete d[from];
    }
  }
  if (name === 'LoginLog') {
    // user/email doplní server z přihlášení
    delete d.user_id; delete d.email;
  }
  if (name === 'BufferNode') {
    // owner vždy přihlášený uživatel (createRule to stejně vynucuje)
    d.owner = pb.authStore.record?.id;
  }
  return d;
};

const buildFilter = (name, query) => {
  const parts = [];
  const params = {};
  let i = 0;
  for (const [key, val] of Object.entries(query || {})) {
    const field = (FIELD_MAP[name] || {})[key] || key;
    const p = `p${i++}`;
    parts.push(`${field} = {:${p}}`);
    params[p] = val;
  }
  return pb.filter(parts.join(' && '), params);
};

const entityApi = (name) => {
  const col = COLLECTIONS[name];
  return {
    async list(sort, limit, opts = {}) {
      const res = await pb.collection(col).getList(1, limit || 200, {
        sort: mapSort(sort),
        ...(opts.fields ? { fields: opts.fields } : {}),
      });
      return res.items.map((r) => toDto(name, r));
    },
    async filter(query, sort, limit) {
      if (query && query.id && Object.keys(query).length === 1) {
        try {
          const r = await pb.collection(col).getOne(query.id);
          return [toDto(name, r)];
        } catch (err) {
          if (err?.status === 404) return [];
          throw err;
        }
      }
      const res = await pb.collection(col).getList(1, limit || 200, {
        filter: buildFilter(name, query),
        sort: mapSort(sort),
      });
      return res.items.map((r) => toDto(name, r));
    },
    // Jedna položka dle id; opts.fields = PB jména polí (např. 'updated') — levný
    // dotaz na verzi bez tahání celé mapy. DTO má vyplněná jen vyžádaná pole.
    async get(id, opts = {}) {
      const r = await pb.collection(col).getOne(id, opts.fields ? { fields: opts.fields } : {});
      return toDto(name, r);
    },
    // Stránkovaný výpis — na rozdíl od list()/filter() vrací i totalItems/totalPages,
    // takže jde postavit stránkování bez tahání celé kolekce. rawFilter je hotový
    // PB filtr (např. 'read = false'), query je objekt jako u filter().
    // `fields` = PB field names, as in list() (a cheap listing without the JSON blobs).
    async listPage(sort, page = 1, perPage = 30, { query, rawFilter, fields } = {}) {
      const filter = rawFilter || (query ? buildFilter(name, query) : undefined);
      const res = await pb.collection(col).getList(page, perPage, {
        sort: mapSort(sort),
        ...(filter ? { filter } : {}),
        ...(fields ? { fields } : {}),
      });
      return {
        items: res.items.map((r) => toDto(name, r)),
        page: res.page,
        perPage: res.perPage,
        totalItems: res.totalItems,
        totalPages: res.totalPages,
      };
    },
    // Jen počet (načte 1 položku kvůli totalItems) — pro badge nepřečtených, kde
    // spočítat to z načtené stránky by dalo špatné číslo.
    async count({ query, rawFilter } = {}) {
      const filter = rawFilter || (query ? buildFilter(name, query) : undefined);
      // only the total is read — without `fields` the one record came whole (a project with all its steps)
      const res = await pb.collection(col).getList(1, 1, { fields: 'id', ...(filter ? { filter } : {}) });
      return res.totalItems;
    },
    async create(data) {
      const r = await pb.collection(col).create(toPayload(name, data));
      return toDto(name, r);
    },
    // `options` = fetch options for this one request (the map editor sends its last save with
    // `keepalive` when the page is being closed)
    async update(id, data, options) {
      const r = await pb.collection(col).update(id, toPayload(name, data), options);
      return toDto(name, r);
    },
    async delete(id) {
      await pb.collection(col).delete(id);
      return { success: true };
    },
  };
};

// PocketBase's own English sentences never go to the screen (finding F4-07): the person
// reads OUR translated text, or the sentence our own hook wrote (wrong registration key,
// closed registration, account limit) — see lib/serverReason.js.
const authError = (err, fallback, message) => {
  const e = new Error(message || fallback);
  e.status = err?.status;
  return e;
};
// no answer from the server at all (offline, server down) — the SDK reports status 0
const authFallback = (err, key) => i18next.t(err?.status ? key : 'errors:auth.serverUnreachable');

// Offline data v service workeru NEJSOU vázaná na účet. Na sdíleném telefonu
// by po přepnutí uživatele ukázala „Můj den" toho předchozího — proto se maže
// při KAŽDÉ změně identity, ne jen při odhlášení (odhlásit se dá i vypršením
// session, kdy logout() nikdo nezavolá). Cache je jen záchrana bez signálu,
// takže smazat ji navíc nikdy nic nestojí.
export async function clearOfflineData() {
  // klíče asistenta (`kb-chat-*`) patří k účtu — pryč při každém přihlášení i odhlášení (F4-06)
  smazKliceAsistenta();
  try {
    if (typeof caches === 'undefined') return;
    const keys = await caches.keys();
    // PŘECHOD: mazat i staré jméno cache, jinak po aktualizaci zůstanou viset stará data
    await Promise.all(keys.filter((k) => k.startsWith('kb-data-') || k.startsWith('flowmap-data-')).map((k) => caches.delete(k)));
  } catch (err) { /* offline cache je bonus, přihlášení kvůli ní padnout nesmí */ }
}

// Rozpracovaný/hotový slib s údaji organizace — viz komentář u org.get().
let orgCache = null;

export const base44 = {
  entities: {
    GoalMap: entityApi('GoalMap'),
    Comment: entityApi('Comment'),
    Template: entityApi('Template'),
    User: entityApi('User'),
    LoginLog: entityApi('LoginLog'),
    BufferNode: entityApi('BufferNode'),
    Task: entityApi('Task'),
    TaskComment: entityApi('TaskComment'),
    Notification: entityApi('Notification'),
    DailySummary: entityApi('DailySummary'),
    Client: entityApi('Client'),
    TimeEntry: entityApi('TimeEntry'),
    AgentRun: entityApi('AgentRun'),
    NodeFile: entityApi('NodeFile'),
    ExternalContact: entityApi('ExternalContact'),
  },

  auth: {
    async me() {
      if (!pb.authStore.isValid) {
        const e = new Error(i18next.t('errors:auth.notLoggedIn')); e.status = 401; throw e;
      }
      try {
        // Not the SDK's authRefresh(): it stores whatever came back before anybody can look at
        // it, and an answer whose body was cut short (the page reloaded or left in the middle
        // of the check) reads as an EMPTY success there — the token in the browser was
        // overwritten with nothing and the next page found the person signed out (found by
        // the regression before v1.16.0). The answer is stored only when it carries a sign-in.
        const res = await pb.send('/api/collections/users/auth-refresh', { method: 'POST' });
        if (!res?.token || !res?.record?.id) throw new Error('auth-refresh: an answer without a sign-in'); // no status = "unknown", like a dropped connection
        if (signInChangedElsewhere()) throw new Error('auth-refresh: changed in another tab'); // ours must not overwrite it
        pb.authStore.save(res.token, res.record);
        return toDto('User', res.record);
      } catch (err) {
        // Odhlásit JEN když server přihlášení odmítl (vypršelo, změněné heslo, smazaný
        // účet). Výpadek sítě nebo 5xx při nasazování dřív přihlášení taky smazal — počítač
        // spuštěný dřív než Wi-Fi (aplikace pro Windows po startu systému) tak odhlásil
        // každého. Přihlášení zůstane a další pokus (obnovení stránky) ho ověří znovu.
        if (err?.status === 401 || err?.status === 403) {
          pb.authStore.clear();
          clearOfflineData(); // vypršelá session je taky odhlášení
        }
        throw authError(err, i18next.t('errors:auth.refreshFailed'));
      }
    },
    // The signed-in account as the browser remembers it (no request). Used when the server
    // cannot be reached at start: the person stays signed in with what we know (finding F5-02).
    rememberedUser() {
      // (a stored token without the account record is not a remembered person)
      return pb.authStore.isValid && pb.authStore.record?.id ? toDto('User', pb.authStore.record) : null;
    },
    async loginViaEmailPassword(email, password) {
      try {
        const res = await pb.collection('users').authWithPassword(String(email || '').trim().toLowerCase(), password);
        await clearOfflineData();
        return toDto('User', res.record);
      } catch (err) {
        // 400 = wrong e-mail or password; anything else is not the person's typo
        throw authError(err, authFallback(err, err?.status === 400 ? 'errors:auth.invalidCredentials' : 'errors:auth.loginFailed'), serverReason(err));
      }
    },
    // Přihlášení přes Google (jen když instance má nakonfigurovaný OAuth client).
    async googleEnabled() {
      try {
        const m = await pb.collection('users').listAuthMethods();
        return !!(m?.oauth2?.enabled && (m.oauth2.providers || []).some((p) => p.name === 'google'));
      } catch (err) {
        return false;
      }
    },
    async loginViaGoogle({ setupCode } = {}) {
      try {
        const res = await pb.collection('users').authWithOAuth2({
          provider: 'google',
          // createData se použije JEN když OAuth zakládá nový účet — server pak
          // v create hooku vidí setup_code/language stejně jako u register().
          createData: {
            language: i18next.language === 'en' ? 'en' : 'cs',
            ...(setupCode ? { setup_code: setupCode } : {}),
          },
        });
        await clearOfflineData();
        return toDto('User', res.record);
      } catch (err) {
        // serverová hláška (např. „chybí aktivační kód") je užitečnější než generická
        throw authError(err, i18next.t('errors:auth.googleFailed'), serverReason(err));
      }
    },
    async register({ email, password, setupCode }) {
      // e-mail malými písmeny — server (hook users) ho tak ukládá, PocketBase hledá přesně
      email = String(email || '').trim().toLowerCase();
      try {
        await pb.collection('users').create({
          email, password, passwordConfirm: password,
          // Jazyk MUSÍ na účet hned při zakládání: ověřovací mail odchází dřív,
          // než se člověk poprvé přihlásí (teprve tam se jazyk dosud ukládal),
          // takže bez tohohle chodí první mail vždycky ve výchozím jazyce.
          language: i18next.language === 'en' ? 'en' : 'cs',
          ...(setupCode ? { setup_code: setupCode } : {}), // registrační klíč instance (cloud)
        });
        await pb.collection('users').authWithPassword(String(email || '').trim().toLowerCase(), password);
        await clearOfflineData();
      } catch (err) {
        const data = err?.response?.data || {};
        // PocketBase's own validation is English and, to a visitor who is not signed in, does
        // not even name the field ("Failed to create record.") — so a refused create with no
        // sentence of ours gets one translated text that names the likely causes.
        const key = data.email?.code === 'validation_not_unique' ? 'errors:auth.emailTaken'
          : data.password?.code ? 'errors:auth.passwordRefused'
            : err?.status === 400 ? 'errors:auth.registerRefused' : 'errors:auth.registerFailed';
        throw authError(err, authFallback(err, key), serverReason(err));
      }
    },
    async resetPasswordRequest(email) {
      await pb.collection('users').requestPasswordReset(String(email || '').trim().toLowerCase());
    },
    async resetPassword({ resetToken, newPassword }) {
      await pb.collection('users').confirmPasswordReset(resetToken, newPassword, newPassword);
    },
    logout(redirectUrl) {
      pb.authStore.clear();
      clearOfflineData(); // bez await: přesměrování čekat nemusí, smazání doběhne
      // replace: back after signing out must not reopen the app page (it would only bounce to sign-in again)
      if (redirectUrl !== undefined) { leavingApp(); window.location.replace('/login'); }
    },
    redirectToLogin() {
      leavingApp(); // the layers unmounting now must not start a history step that races the redirect
      window.location.replace('/login');
    },
  },

  // Hlášení chyby nebo nápadu provozovateli. Server routu vůbec nemá, když
  // není nastavené KB_REPORT_TO — proto se tlačítko ukazuje jen podle
  // `report_enabled` z /api/kb/config.
  async reportIssue({ kind, text, page, browser, reply, image_base64, image_name }) {
    return await pb.send('/api/kb/report', {
      method: 'POST',
      // snímek jde jako base64 v JSONu (vzor audio přepisu) — multipart by
      // rozbil jednotný tvar requestInfo().body v routě
      body: { kind, text, page, browser, reply: !!reply, ...(image_base64 ? { image_base64, image_name } : {}) },
    });
  },

  users: {
    async inviteUser(email, role) {
      return await pb.send('/api/kb/invite', {
        method: 'POST',
        body: { email, role },
      });
    },
    // adresář členů týmu = getMembers() v api/kb.js (jediná fasáda routy /members, F4-03)
  },

  // registr AI agentů — webhook URL ani tajný klíč se běžnému členovi nikdy
  // neposílají (list vrací jen id/name/description/enabled); plnou podobu vidí
  // přes adminList jen správce AI agentů nebo admin
  aiAgents: {
    async list() {
      const res = await pb.send('/api/kb/ai-agents', { method: 'GET' });
      return res.agents || [];
    },
    // vrací i callback adresu, kterou SERVER opravdu posílá agentům (může se lišit
    // od adresy v prohlížeči — reverzní proxy, LAN vs. veřejná doména)
    async adminList() {
      const res = await pb.send('/api/kb/ai-agents/admin', { method: 'GET' });
      return {
        agents: res.agents || [],
        callbackUrl: res.callback_url || '',
        callbackWarn: !!res.callback_url_warn,
      };
    },
    async save(agent) {
      return await pb.send('/api/kb/ai-agents/save', { method: 'POST', body: agent });
    },
    async remove(id) {
      return await pb.send('/api/kb/ai-agents/delete', { method: 'POST', body: { id } });
    },
  },

  // přílohy u uzlu mapy. Soubor je v kolekci `protected`, takže odkaz ke stažení
  // potřebuje krátkodobý token — bez něj by prohlížeč dostal 403.
  nodeFiles: {
    // Počty příloh pro CELOU mapu — na kartě uzlu se ukazuje odznak se sponkou
    // (Richard 18. 8. 2026: „když přidám komentář, je to vidět na uzlu, ale
    // přílohu ne, a to je škoda"). Jeden dotaz na mapu, ne na každý uzel zvlášť.
    async counts(mapId) {
      // Strop mapy je 200 příloh (server, main.pb.js), takže se sem všechny vejdou.
      // Kdyby se strop někdy zvedl, radši ať odznaky chybí, než aby tiše lhaly.
      const vsechny = await base44.entities.NodeFile.filter({ map_id: mapId }, 'created_date', 500);
      const out = {};
      for (const f of vsechny || []) out[f.node_id] = (out[f.node_id] || 0) + 1;
      return out;
    },
    async list(mapId, nodeId) {
      return await base44.entities.NodeFile.filter({ map_id: mapId, node_id: nodeId }, 'created_date', 100);
    },
    async upload(mapId, nodeId, file) {
      const form = new FormData();
      form.append('map', mapId);
      form.append('node_id', nodeId);
      form.append('name', file.name);
      form.append('size', String(file.size));
      form.append('file', file);
      const rec = await pb.collection('node_files').create(form);
      return toDto('NodeFile', rec);
    },
    // Odkaz místo nahraného souboru: soubor zůstává tam, kde je (Disk, OneDrive,
    // SharePoint, konkrétní e-mail), tým pracuje na AKTUÁLNÍ verzi a instance
    // nedrží cizí data. V hostované verzi je tohle jediná cesta.
    async addLink(mapId, nodeId, url, name) {
      const rec = await pb.collection('node_files').create({
        map: mapId, node_id: nodeId, url: url.trim(),
        name: (name || '').trim() || url.trim().replace(/^https?:\/\//i, '').slice(0, 80),
        size: 0,
      });
      return toDto('NodeFile', rec);
    },
    async remove(id) {
      await pb.collection('node_files').delete(id);
      return { success: true };
    },
    async downloadUrl(dto) {
      const token = await pb.files.getToken();
      return pb.files.getURL({ id: dto.id, collectionId: COLLECTIONS.NodeFile, collectionName: COLLECTIONS.NodeFile }, dto.file, { token });
    },
  },

  // import projektu z JSON — validace i vznik mapy jsou na serveru
  maps: {
    async importJson(payload) {
      return await pb.send('/api/kb/map-import', { method: 'POST', body: payload });
    },
  },

  notifications: {
    // jedno volání místo N PATCHů — zasáhne i notifikace, které klient nemá načtené
    async markAllRead() {
      return await pb.send('/api/kb/notifications/read-all', { method: 'POST', body: {} });
    },
  },

  // OAuth consent pro MCP konektory (claude.ai apod.) — viz OAuthAuthorize.jsx
  oauth: {
    // redirectUri navíc: server vrátí `redirect_ok` (vč. loopback výjimky na port
    // podle RFC 8252 — Claude Code mění port), ať consent nemá vlastní kopii logiky
    async clientInfo(clientId, redirectUri) {
      const q = `client_id=${encodeURIComponent(clientId)}` + (redirectUri ? `&redirect_uri=${encodeURIComponent(redirectUri)}` : '');
      return await pb.send(`/oauth/client-info?${q}`, { method: 'GET' });
    },
    async approve(params) {
      try {
        return await pb.send('/api/kb/oauth/approve', { method: 'POST', body: params });
      } catch (err) {
        const d = err?.response || {};
        throw new Error(d.error_description || d.error || err.message);
      }
    },
  },

  // per-user API klíče (B2) — token se vrací jen při vytvoření
  apiKeys: {
    async list() {
      const res = await pb.send('/api/kb/api-keys', { method: 'GET' });
      return res.keys || [];
    },
    async create(label, scope = 'read', expiresAt = '') {
      return await pb.send('/api/kb/api-keys', { method: 'POST', body: { label, scope, expires_at: expiresAt } });
    },
    async rotate(id) {
      return await pb.send('/api/kb/api-keys/rotate', { method: 'POST', body: { id } });
    },
    async revoke(id) {
      return await pb.send('/api/kb/api-keys/delete', { method: 'POST', body: { id } });
    },
  },

  // nastavení organizace — jeden záznam (název + logo), zapisuje admin
  org: {
    // Název a logo organizace čte na jedné obrazovce až šest nezávislých míst
    // (Home, Tasks, AppHeader, UserAdmin, DocumentTitle, editor mapy). Dotaz se
    // proto drží — sdílí se ROZPRACOVANÝ slib, takže souběžná volání při startu
    // spadnou do jednoho requestu. Vedlejší přínos: nemůže se stát, že jedno
    // místo ukazuje staré logo a druhé nové.
    // ⚠️ Zapomíná se při zápisu (save níž) a při odhlášení (`forget`) — jinak by
    // po odhlášení zůstal název firmy viset dalšímu člověku u stejného počítače.
    // `strict` = the caller must tell "nothing is set" from "the read failed" (the form in administration must
    // not offer empty values to save); the others get null in both cases.
    async get({ strict = false } = {}) {
      if (!orgCache) {
        orgCache = (async () => {
          const res = await pb.collection('org_settings').getList(1, 1);
          const r = res.items[0];
          if (!r) return null;
          return { id: r.id, name: r.name || '', logo_url: r.logo ? pb.files.getURL(r, r.logo) : '', purpose: r.purpose || '' };
        })();
        orgCache.catch(() => { orgCache = null; });   // chybu si nedržet, ať to příště zkusí znovu
      }
      return strict ? orgCache : orgCache.catch(() => null);
    },
    forget() { orgCache = null; },
    async save({ id, name, logoFile, removeLogo }) {
      // The caller may not know the record yet: the purpose questionnaire (or the purpose
      // select in administration) creates it on the server. Creating blindly made a SECOND
      // record and the name was lost on the next load (finding F4-03) — look first.
      if (!id) {
        const res = await pb.collection('org_settings').getList(1, 1);
        id = res.items[0]?.id;
      }
      const form = new FormData();
      form.append('name', name || '');
      if (logoFile) form.append('logo', logoFile);
      if (removeLogo) form.append('logo', '');
      let r;
      if (id) r = await pb.collection('org_settings').update(id, form);
      else {
        try { r = await pb.collection('org_settings').create(form); } catch (err) {
          // the server keeps ONE row: somebody created it in the meantime (a double submit, a second
          // administrator) — find it and update it instead (code analysis 4, M1-07)
          const again = (await pb.collection('org_settings').getList(1, 1)).items[0];
          if (!again) throw err;
          r = await pb.collection('org_settings').update(again.id, form);
        }
      }
      orgCache = null;   // po přejmenování/výměně loga musí ostatní místa číst znovu
      // same shape as get() — a caller that replaces its state with the result must not lose `purpose` (finding F4-03)
      return { id: r.id, name: r.name || '', logo_url: r.logo ? pb.files.getURL(r, r.logo) : '', purpose: r.purpose || '' };
    },
  },

  integrations: {
    Core: {
      async UploadFile({ file }) {
        const form = new FormData();
        form.append('file', file);
        const rec = await pb.collection('uploads').create(form);
        return { file_url: pb.files.getURL(rec, rec.file) };
      },
    },
  },
};
