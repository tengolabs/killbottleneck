// backup.sh naostro: záloha za běhu přes compose, obnova, odmítnutí poškozeného archivu (S8-09, 3. kolo analýzy kódu, 4. 11. 2026).
//
// Sada s dockerem: vlastní compose projekt (kb-backup-test-<otisk>, port jen na 127.0.0.1, složka v tmp)
// místo `docker run`/startInstance — skript sám volá `docker compose ps/exec/images`, bez compose se
// testovat nedá. Provozu se nedotkne: unikátní jméno projektu i kontejneru, po sobě `compose down -v`.
// Co ověřuje: (1) záloha nad BĚŽÍCÍ instancí = archiv ve tvaru pb_data/…, databáze bez -wal/-shm,
// integrity_check ok, všechny záznamy, staging i snímek uklizené; (2) šifrovaná varianta vznikne;
// (3) restore vrátí stav z archivu (záznamy přidané po záloze zmizí) a instance běží; (4) archiv
// s poškozenou databází a archiv s cizí databází (bez _collections) restore ODMÍTNE, instanci
// nezastaví a živá data nechá. Mutačně na obrazu bez sqlite3 (kb-analyza-3): záloha za běhu selže.
const H = require('./_harness'); const { expect } = H;
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const IMG = process.env.KB_TEST_IMAGE;
if (!IMG) { console.log('KB_TEST_IMAGE není nastavený'); process.exit(2); }
const OTISK = crypto.createHash('sha1').update(IMG).digest('hex').slice(0, 6);
const PROJEKT = `kb-backup-test-${OTISK}`;
const PRODUCT = path.join(__dirname, '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), `${PROJEKT}-`));
const sh = (cmd, opts = {}) => execSync(cmd, { cwd: DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
// skript s návratovým kódem a spojeným výstupem (chyby jdou na stderr)
const skript = (args, env = {}) => {
  try { return { rc: 0, out: sh(`bash ./backup.sh ${args} 2>&1`, { env: { ...process.env, ...env } }) }; }
  catch (e) { return { rc: e.status, out: String(e.stdout || '') + String(e.stderr || '') }; }
};
const compose = (args) => sh(`docker compose ${args}`);
const sqlite = (dir, dotaz) => sh(`docker run --rm -v "${dir}:/d" ${IMG} sqlite3 /d/data.db "${dotaz}"`).trim();
const zdravi = async (base) => { try { return (await fetch(`${base}/api/health`)).ok; } catch { return false; } };
const uklid = () => {
  try { compose('down -v --remove-orphans -t 2'); } catch { /* už neběží */ }
  try { sh(`docker rmi -f ${PROJEKT}-killbottleneck`); } catch { /* nebyl */ }
  // pb_data zakládá docker (root) — smazat přes kontejner, pak zbytek
  try { sh(`docker run --rm -v "${DIR}:/t" ${IMG} sh -c "rm -rf /t/pb_data /t/pb_data.old /t/pb_data.* /t/bad /t/good"`); } catch { /* nic */ }
  fs.rmSync(DIR, { recursive: true, force: true });
};

// úklid v try/finally uvnitř běhu: H.beh po finish() volá process.exit, .finally za ním by se nedočkal
H.beh(async () => { try {
  // ---- vlastní compose projekt: dodávaný docker-compose.yml + backup.sh, obraz z KB_TEST_IMAGE ----
  fs.copyFileSync(path.join(PRODUCT, 'docker-compose.yml'), path.join(DIR, 'docker-compose.yml'));
  fs.copyFileSync(path.join(PRODUCT, 'backup.sh'), path.join(DIR, 'backup.sh'));
  fs.writeFileSync(path.join(DIR, '.env'), `COMPOSE_PROJECT_NAME=${PROJEKT}\nKB_NAME=${PROJEKT}\nKB_PORT=127.0.0.1:0\nKB_PURPOSE_ASK=0\nKB_RATE_LIMITS=0\n`);
  sh(`docker tag ${IMG} ${PROJEKT}-killbottleneck`);   // compose --no-build čeká <projekt>-<služba>
  compose('up -d --no-build');
  // KB_PORT=127.0.0.1:0 = port přiděluje docker PŘI KAŽDÉM startu kontejneru — po restore (stop/start) se čte znovu
  const ctiBase = () => `http://127.0.0.1:${compose('port killbottleneck 8090').trim().split(':').pop()}`;
  let base = ctiBase();
  const api = async (method, p, { token, body } = {}) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    let json = null; try { json = await res.json(); } catch { /* prázdné */ }
    return { status: res.status, json };
  };
  await H.waitFor(() => zdravi(base), { timeout: 60000, krok: 1000, popis: 'instance naběhla' });
  sh(`docker exec ${PROJEKT} /app/pocketbase superuser upsert su@e2e.local supersu12345`);
  const prihlas = async () => (await api('POST', '/api/collections/_superusers/auth-with-password', { body: { identity: 'su@e2e.local', password: 'supersu12345' } })).json.token;
  const su = await prihlas();
  expect(!!su, 'superuser přihlášen');
  // KB-01 (external review 14. 12. 2026): a restore is proven by the records AND an attachment, so the
  // collection has a file field and is readable without a token (file URLs then need no file token)
  expect((await api('POST', '/api/collections', { token: su, body: { name: 'backup_test', type: 'base', listRule: '', viewRule: '', fields: [{ name: 'v', type: 'text' }, { name: 'f', type: 'file', maxSelect: 1, maxSize: 100000 }] } })).status === 200, 'kolekce backup_test');
  const zapis = async (od, do_, token) => { let ok = 0; for (let i = od; i < do_; i++) if ((await api('POST', '/api/collections/backup_test/records', { token, body: { v: `z${i}` } })).status === 200) ok++; return ok; };
  const pocet = async (token) => (await api('GET', '/api/collections/backup_test/records?perPage=1', { token })).json.totalItems;
  const PRILOHA = 'KB-01 attachment survives the restore';
  const sPrilohou = async (token) => {
    const fd = new FormData(); fd.append('v', 'z0'); fd.append('f', new Blob([PRILOHA], { type: 'text/plain' }), 'priloha.txt');
    const res = await fetch(`${base}/api/collections/backup_test/records`, { method: 'POST', headers: { Authorization: token }, body: fd });
    return res.ok ? res.json() : null;
  };
  const prilohaRec = await sPrilohou(su);
  expect(!!(prilohaRec && prilohaRec.f), 'záznam s přílohou vznikl');
  // the attachment as the restored instance serves it (by record id, the file name carries a random suffix)
  const prilohaTed = async () => {
    try {
      const rec = (await api('GET', `/api/collections/backup_test/records/${prilohaRec.id}`)).json;
      if (!rec || !rec.f) return null;
      const res = await fetch(`${base}/api/files/backup_test/${prilohaRec.id}/${rec.f}`);
      return res.ok ? await res.text() : null;
    } catch { return null; }
  };
  expect(await zapis(1, 50, su) === 49 && await pocet(su) === 50, 'před zálohou 50 záznamů (jeden s přílohou)');

  // ---- (1) záloha nad běžící instancí ----
  // backup.sh names the archive with `date +%F` = LOCAL date; toISOString() is UTC and broke the suite
  // between 00:00 and 01:00 CET.
  const ted = new Date();
  const datum = `${ted.getFullYear()}-${String(ted.getMonth() + 1).padStart(2, '0')}-${String(ted.getDate()).padStart(2, '0')}`;
  let r = skript('');
  expect(r.rc === 0, `./backup.sh skončil 0 (${r.rc})\n${r.out}`);
  expect(/consistent database snapshot/.test(r.out), 'skript hlásí snímek databáze za běhu');
  const archiv = path.join(DIR, `kb-backup-${datum}.tgz`);
  expect(fs.existsSync(archiv), `vznikl ${path.basename(archiv)}`);
  const obsah = sh(`tar tzf "${archiv}"`).trim().split('\n');
  expect(obsah.includes('pb_data/data.db') && obsah.includes('pb_data/auxiliary.db'), 'archiv má pb_data/data.db i pb_data/auxiliary.db (tvar pb_data/… zachován)');
  expect(!obsah.some((x) => /\.db-(wal|shm)$/.test(x)), 'archiv je bez -wal/-shm');
  expect(!obsah.some((x) => /backup-snapshot|backup-tmp/.test(x)), 'archiv neobsahuje snímek ani staging');
  const zive = fs.readdirSync(path.join(DIR, 'pb_data')).filter((f) => !/^(data|auxiliary)\.db(-.*)?$/.test(f));
  expect(zive.every((f) => obsah.some((x) => x === `pb_data/${f}` || x.startsWith(`pb_data/${f}/`))), `ostatní obsah pb_data je v archivu (${zive.join(', ') || 'nic dalšího'})`);
  expect(!fs.existsSync(path.join(DIR, 'pb_data.backup-tmp')) && !fs.existsSync(path.join(DIR, 'pb_data/.kb-backup-snapshot')), 'staging i snímek po sobě uklizené');
  expect((fs.statSync(archiv).mode & 0o777) === 0o600, 'archiv má práva 600');
  fs.mkdirSync(path.join(DIR, 'good')); sh(`tar xzf "${archiv}" -C good`);
  expect(sqlite(path.join(DIR, 'good/pb_data'), 'PRAGMA integrity_check;') === 'ok', 'databáze z archivu: integrity_check ok');
  expect(sqlite(path.join(DIR, 'good/pb_data'), 'SELECT count(*) FROM backup_test;') === '50', 'databáze z archivu má všech 50 záznamů');

  // ---- (2) šifrovaná varianta ----
  r = skript('', { KB_BACKUP_PASSPHRASE: 'test-heslo' });
  expect(r.rc === 0 && fs.existsSync(`${archiv}.gpg`), `šifrovaná záloha vznikla (${r.rc})`);

  // ---- (3) obnova: záznamy přidané po záloze zmizí ----
  expect(await zapis(50, 60, su) === 10 && await pocet(su) === 60, 'po záloze 60 záznamů');
  r = skript(`restore kb-backup-${datum}.tgz`);
  expect(r.rc === 0, `restore skončil 0 (${r.rc})\n${r.out}`);
  expect(/Checking database integrity/.test(r.out) && !/Warning: could not check/.test(r.out), 'restore databázi zkontroloval (ne přeskočil)');
  base = ctiBase();
  await H.waitFor(() => zdravi(base), { timeout: 60000, krok: 1000, popis: 'instance po obnově' });
  const su2 = await prihlas();
  expect(!!su2, 'po obnově jde přihlásit superusera z archivu');
  expect(await pocet(su2) === 50, 'po obnově je 50 záznamů (stav z archivu)');
  expect(fs.readdirSync(DIR).some((f) => /^pb_data\.old/.test(f)), 'stará data zůstala v pb_data.old*');

  // ---- (4) poškozený a cizí archiv restore odmítne, instanci nezastaví ----
  const bad = path.join(DIR, 'bad'); fs.mkdirSync(path.join(bad, 'pb_data'), { recursive: true });
  fs.writeFileSync(path.join(bad, 'pb_data/data.db'), Buffer.concat([Buffer.from('SQLite format 3\0'), crypto.randomBytes(8192)]));
  sh('tar czf bad-rozbity.tgz -C bad pb_data');
  const start = sh(`docker inspect -f '{{.State.StartedAt}}' ${PROJEKT}`).trim();
  r = skript('restore bad-rozbity.tgz');
  expect(r.rc === 1 && /Refusing to restore: the archive's database/.test(r.out), `poškozená databáze: restore odmítl (${r.rc})`);
  // cizí databáze: platná SQLite, ale bez tabulky _collections
  sh(`docker run --rm -v "${bad}/pb_data:/d" ${IMG} sh -c "rm -f /d/data.db && sqlite3 /d/data.db 'CREATE TABLE t(a);'"`);
  sh('tar czf bad-cizi.tgz -C bad pb_data');
  r = skript('restore bad-cizi.tgz');
  expect(r.rc === 1 && /Refusing to restore/.test(r.out), `cizí databáze bez _collections: restore odmítl (${r.rc})`);
  expect(sh(`docker inspect -f '{{.State.StartedAt}}' ${PROJEKT}`).trim() === start, 'instance při odmítnutí nebyla zastavena');
  expect(!fs.existsSync(path.join(DIR, 'pb_data.restore-tmp')), 'po odmítnutí žádný staging');
  expect(await pocet(su2) === 50, 'živá data po odmítnutí nedotčená (50)');

  // ---- (5) KB-01 (external review 14. 12. 2026): an archive without a usable database, or a check that
  // cannot run, is refused BEFORE the instance stops; earlier copies are kept; a failed start rolls back ----
  // A docker double in front of the real one: only the calls named by the env variables fail,
  // everything else goes to the real docker (the script itself needs compose ps/stop/start/exec).
  const realDocker = sh('command -v docker').trim();
  fs.mkdirSync(path.join(DIR, 'fakebin'));
  fs.writeFileSync(path.join(DIR, 'fakebin/docker'), `#!/bin/sh
if [ "$1" = "run" ] && [ -n "$FAKE_DOCKER_RUN_RC" ]; then echo "docker: simulated failure" >&2; exit "$FAKE_DOCKER_RUN_RC"; fi
if [ "$1" = "compose" ] && [ "$2" = "start" ] && [ -n "$FAKE_START_FAIL_ONCE" ] && [ ! -e "$FAKE_START_FAIL_ONCE" ]; then : > "$FAKE_START_FAIL_ONCE"; echo "simulated start failure" >&2; exit 1; fi
if [ "$1" = "compose" ] && [ "$2" = "exec" ] && [ -n "$FAKE_HEALTH_FAIL" ]; then echo "simulated health failure" >&2; exit 1; fi
exec "${realDocker}" "$@"
`, { mode: 0o755 });
  const sFalesnym = (args, env = {}) => skript(args, { PATH: `${path.join(DIR, 'fakebin')}:${process.env.PATH}`, ...env });
  const startedAt = () => sh(`docker inspect -f '{{.State.StartedAt}}' ${PROJEKT}`).trim();
  const bezi = () => sh(`docker inspect -f '{{.State.Running}}' ${PROJEKT}`).trim() === 'true';
  const archivZ = (jmeno, priprav) => {
    const d = path.join(DIR, `kb01-${jmeno}`); fs.mkdirSync(path.join(d, 'pb_data'), { recursive: true });
    priprav(path.join(d, 'pb_data'));
    sh(`tar czf kb01-${jmeno}.tgz -C "${d}" pb_data`);
    return `kb01-${jmeno}.tgz`;
  };
  const odmitnuto = async (popis, r) => {
    expect(r.rc !== 0 && /Refusing to restore/.test(r.out), `${popis}: restore odmítl s nenulovým kódem (${r.rc})\n${r.out.slice(-400)}`);
    expect(startedAt() === start && bezi(), `${popis}: instance nebyla zastavena`);
    expect(await pocet(su2) === 50, `${popis}: živých 50 záznamů dostupných`);
  };
  // archive with pb_data/storage only (no data.db) — used to pass the check and replace the database
  const bezDb = archivZ('bez-db', (pb) => { fs.mkdirSync(path.join(pb, 'storage/x'), { recursive: true }); fs.writeFileSync(path.join(pb, 'storage/x/a.txt'), 'x'); });
  await odmitnuto('archiv jen se storage (bez data.db)', skript(`restore ${bezDb}`));
  const prazdna = archivZ('prazdna-db', (pb) => { fs.writeFileSync(path.join(pb, 'data.db'), ''); });
  await odmitnuto('prázdná data.db', skript(`restore ${prazdna}`));
  // the check cannot run at all (docker run → 125) — used to restore unchecked after a warning
  await odmitnuto('kontrolu nejde spustit (kód 125)', sFalesnym(`restore kb-backup-${datum}.tgz`, { FAKE_DOCKER_RUN_RC: '125' }));
  await odmitnuto('kontrolu nejde spustit (kód 126)', sFalesnym(`restore kb-backup-${datum}.tgz`, { FAKE_DOCKER_RUN_RC: '126' }));

  // an earlier copy must survive the next restore (pb_data.old is root-owned, written by the container)
  const OLD = () => fs.readdirSync(DIR).filter((f) => /^pb_data\.old/.test(f));
  // (the original script left `pb_data.old`, the fixed one `pb_data.old-<time>` — the marker goes into whichever exists)
  const prvniKopie = OLD()[0];
  expect(!!prvniKopie, `dřívější kopie existuje (${OLD().join(', ')})`);
  sh(`docker run --rm -v "${DIR}:/t" ${IMG} sh -c "echo keep > /t/${prvniKopie}/KB01-MARKER"`);
  expect(await zapis(50, 55, su2) === 5 && await pocet(su2) === 55, 'před šifrovanou obnovou 55 záznamů');
  r = skript(`restore kb-backup-${datum}.tgz.gpg`, { KB_BACKUP_PASSPHRASE: 'test-heslo' });
  expect(r.rc === 0, `obnova .tgz.gpg skončila 0 (${r.rc})\n${r.out.slice(-600)}`);
  base = ctiBase();
  await H.waitFor(() => zdravi(base), { timeout: 60000, krok: 1000, popis: 'instance po šifrované obnově' });
  let su3 = await prihlas();
  expect(await pocet(su3) === 50, 'po obnově .tgz.gpg je 50 záznamů');
  expect(await prilohaTed() === PRILOHA, 'po obnově .tgz.gpg je příloha dostupná se stejným obsahem');
  expect(OLD().some((d) => fs.existsSync(path.join(DIR, d, 'KB01-MARKER'))), `dřívější kopie (KB01-MARKER) zůstala: ${OLD().join(', ')}`);
  expect(!fs.existsSync(path.join(DIR, 'pb_data.restore-tmp.tgz')), 'dešifrovaná kopie uklizená');
  // and once more right away (repeated restore, the older copies stay)
  const predOpakovanim = OLD().length;
  r = skript(`restore kb-backup-${datum}.tgz`);
  expect(r.rc === 0, `opakovaná obnova skončila 0 (${r.rc})\n${r.out.slice(-600)}`);
  base = ctiBase();
  await H.waitFor(() => zdravi(base), { timeout: 60000, krok: 1000, popis: 'instance po opakované obnově' });
  su3 = await prihlas();
  expect(await pocet(su3) === 50 && await prilohaTed() === PRILOHA, 'po opakované obnově 50 záznamů i příloha');
  expect(OLD().length === predOpakovanim + 1, `opakovaná obnova přidala další kopii (${predOpakovanim} → ${OLD().length})`);

  // a start that fails puts the previous data back and starts the instance on them
  expect(await zapis(60, 63, su3) === 3 && await pocet(su3) === 53, 'před selháním startu 53 záznamů');
  const startOnce = path.join(DIR, 'start-failed-once');
  r = sFalesnym(`restore kb-backup-${datum}.tgz`, { FAKE_START_FAIL_ONCE: startOnce });
  expect(r.rc !== 0 && /rolled back|previous data/i.test(r.out), `selhání startu: nenulový kód a návrat (${r.rc})\n${r.out.slice(-600)}`);
  base = ctiBase();
  await H.waitFor(() => zdravi(base), { timeout: 60000, krok: 1000, popis: 'instance po návratu' });
  su3 = await prihlas();
  expect(bezi() && await pocet(su3) === 53, 'po selhání startu běží instance na původních datech (53)');

  // the health check never passes, not even after the rollback: both copies stay and their paths are printed
  r = sFalesnym(`restore kb-backup-${datum}.tgz`, { FAKE_HEALTH_FAIL: '1', KB_RESTORE_HEALTH_TIMEOUT: '3' });
  expect(r.rc !== 0, `zdraví se nepotvrdí: nenulový kód (${r.rc})`);
  const cesty = [...r.out.matchAll(/(pb_data[\w.-]*)/g)].map((m) => m[1]).filter((p) => p !== 'pb_data' && fs.existsSync(path.join(DIR, p)));
  expect(cesty.length >= 1 && /both copies|kept/i.test(r.out), `zdraví se nepotvrdí: výpis cest k oběma kopiím (${cesty.join(', ')})\n${r.out.slice(-600)}`);
  expect(!/PASSPHRASE|test-heslo/.test(r.out), 'výpis bez tajných údajů');
  base = ctiBase();
  await H.waitFor(() => zdravi(base), { timeout: 60000, krok: 1000, popis: 'instance po neověřeném návratu' });
  su3 = await prihlas();
  expect(await pocet(su3) === 53, 'živá jsou původní data (53)');

  // ---- (6) KB-12 (external review 14. 12. 2026): a failed second backup of the same day must not destroy the
  // first one; the archive is private from its first byte; two backups at once; `compose ps` failing ----
  // tar/gpg doubles: with FAKE_TAR_FAIL / FAKE_GPG_FAIL they write half an archive and fail (a full disk looks
  // like that); FAKE_TAR_SLEEP holds a backup in progress; FAKE_UMASK_LOG records the umask tar runs under.
  const realTar = sh('command -v tar').trim();
  const realGpg = sh('command -v gpg').trim();
  fs.writeFileSync(path.join(DIR, 'fakebin/tar'), `#!/bin/bash
case "$1" in c*)
  [ -z "$FAKE_UMASK_LOG" ] || umask > "$FAKE_UMASK_LOG"
  [ -z "$FAKE_TAR_SLEEP" ] || sleep "$FAKE_TAR_SLEEP"
  if [ -n "$FAKE_TAR_FAIL" ]; then
    if [ "$1" = "czf" ]; then head -c 4096 /dev/urandom > "$2"; else head -c 4096 /dev/urandom; fi
    echo "tar: simulated write error (No space left on device)" >&2; exit 2
  fi;;
esac
exec "${realTar}" "$@"
`, { mode: 0o755 });
  fs.writeFileSync(path.join(DIR, 'fakebin/gpg'), `#!/bin/bash
if [ -n "$FAKE_GPG_FAIL" ] && [[ " $* " == *" --symmetric "* ]]; then
  out=""; prev=""; for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done
  cat > /dev/null; [ -z "$out" ] || head -c 4096 /dev/urandom > "$out"
  echo "gpg: simulated failure" >&2; exit 2
fi
exec "${realGpg}" "$@"
`, { mode: 0o755 });
  fs.writeFileSync(path.join(DIR, 'fakebin/docker'), fs.readFileSync(path.join(DIR, 'fakebin/docker'), 'utf8').replace('exec "', 'if [ "$1" = "compose" ] && [ "$2" = "ps" ] && [ -n "$FAKE_PS_FAIL" ]; then echo "simulated compose ps failure" >&2; exit 1; fi\nexec "'));
  const otisk = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const archGpg = `${archiv}.gpg`;
  r = skript('');
  expect(r.rc === 0 && fs.existsSync(archiv), `výchozí záloha dne (${r.rc})`);
  const pred = otisk(archiv); const predGpg = otisk(archGpg);
  const bezZbytku = () => !fs.readdirSync(DIR).some((f) => /^kb-backup-.*\.(tmp|part)/.test(f) || /\.tgz(\.gpg)?\.tmp/.test(f));
  for (const [popis, env, cil, puvodni] of [
    ['tar selže uprostřed (plný disk)', { FAKE_TAR_FAIL: '1' }, archiv, pred],
    ['tar selže při šifrované záloze', { FAKE_TAR_FAIL: '1', KB_BACKUP_PASSPHRASE: 'test-heslo' }, archGpg, predGpg],
    ['gpg selže', { FAKE_GPG_FAIL: '1', KB_BACKUP_PASSPHRASE: 'test-heslo' }, archGpg, predGpg],
    ['docker compose ps selže', { FAKE_PS_FAIL: '1' }, archiv, pred],
  ]) {
    r = sFalesnym('', env);
    expect(r.rc !== 0, `${popis}: nenulový kód (${r.rc})`);
    expect(fs.existsSync(cil) && otisk(cil) === puvodni, `${popis}: dřívější archiv téhož dne beze změny`);
    expect(bezZbytku(), `${popis}: žádný rozpracovaný soubor nezůstal (${fs.readdirSync(DIR).filter((f) => /kb-backup/.test(f)).join(', ')})`);
  }
  expect(/running|compose ps/i.test(r.out), `chyba compose ps je vysvětlená (${r.out.trim().split('\n').pop()})`);
  // private from the first byte: tar runs under umask 077
  const umaskLog = path.join(DIR, 'umask.log');
  r = sFalesnym('', { FAKE_UMASK_LOG: umaskLog });
  expect(r.rc === 0 && fs.readFileSync(umaskLog, 'utf8').trim().endsWith('077'), `archiv vzniká pod umask 077 (${fs.existsSync(umaskLog) ? fs.readFileSync(umaskLog, 'utf8').trim() : 'nic'})`);
  expect((fs.statSync(archiv).mode & 0o777) === 0o600, 'archiv 0600');
  // two backups at once: the second one is refused, the first one finishes
  const { spawn } = require('child_process');
  const prvni = spawn('bash', ['./backup.sh'], { cwd: DIR, env: { ...process.env, PATH: `${path.join(DIR, 'fakebin')}:${process.env.PATH}`, FAKE_TAR_SLEEP: '6' } });
  let prvniOut = ''; prvni.stdout.on('data', (d) => { prvniOut += d; }); prvni.stderr.on('data', (d) => { prvniOut += d; });
  const prvniKonec = new Promise((res) => prvni.on('close', res));
  await H.sleep(3000);
  r = skript('');
  expect(r.rc !== 0 && /already running|another backup/i.test(r.out), `souběžná druhá záloha odmítnuta (${r.rc}: ${r.out.trim().split('\n').pop()})`);
  const rcPrvni = await prvniKonec;
  expect(rcPrvni === 0 && fs.existsSync(archiv), `první záloha doběhla (${rcPrvni})\n${prvniOut.slice(-300)}`);
  r = skript('');
  expect(r.rc === 0, `po doběhnutí jde zálohovat znovu (${r.rc})`);
} finally { uklid(); } }, { nazev: 'BACKUP-SKRIPT' });
