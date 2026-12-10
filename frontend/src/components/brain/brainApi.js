import { Bomb, Brain, Calculator, Clock, Copy, Eye, HeartHandshake, LayoutGrid, Palette, Puzzle, Repeat, Route, Shuffle, SpellCheck, UsersRound } from 'lucide-react';
import { pb } from '@/api/pb';

// Brain training zone — client side of the game contract (README.md in this folder) and of the server
// routes in server/pb_hooks/brain.pb.js. Keep GAMES in sync with server/pb_hooks/brain.js.
export const GAMES = [
  // phoneLevels: Expert 30×16 needs ~630 px of board — under 640 px the board would scroll inside the frame and the
  // scrolling fights the long press (flag), so a phone gets three levels (decision 16 Nov 2026 after the checkup)
  { id: 'mines', Icon: Bomb, levels: 4, phoneLevels: 3, better: 'low', unit: 'seconds', skill: 'skillLogic' },
  { id: 'memory', Icon: Copy, levels: 3, better: 'low', unit: 'seconds', skill: 'skillMemory' },
  { id: 'word', Icon: SpellCheck, levels: 1, better: 'low', unit: 'guesses', skill: 'skillLanguage' },
  { id: 'math', Icon: Calculator, levels: 3, better: 'high', unit: 'correct', skill: 'skillSpeed' },
  { id: 'stroop', Icon: Palette, levels: 3, better: 'high', unit: 'points', skill: 'skillFocus' },
  { id: 'sudoku', Icon: LayoutGrid, levels: 3, better: 'low', unit: 'seconds', skill: 'skillLogic' },
  { id: 'clock', Icon: Clock, levels: 3, better: 'high', unit: 'correct', skill: 'skillOrientation' },
  // phase 2 (16 Nov 2026) — one of the 11 is the game of the day, picked by the server (summary.today.game)
  { id: 'maze', Icon: Route, levels: 3, better: 'low', unit: 'seconds', skill: 'skillSpatial' },
  { id: 'sequence', Icon: Repeat, levels: 3, better: 'high', unit: 'steps', skill: 'skillMemory' },
  { id: 'anagram', Icon: Shuffle, levels: 3, better: 'high', unit: 'correct', skill: 'skillLanguage' },
  { id: 'missing', Icon: Eye, levels: 3, better: 'high', unit: 'correct', skill: 'skillFocus' },
];
export const GAME_IDS = GAMES.map((g) => g.id);
export const gameMeta = (id) => GAMES.find((g) => g.id === id) || null;
// how many levels the hub offers here: fewer on a narrow window when the game says so (phoneLevels)
export const maxLevels = (id, narrow) => { const m = gameMeta(id); return !m ? 1 : narrow && m.phoneLevels ? Math.min(m.levels, m.phoneLevels) : m.levels; };
export const GAMES_VERSION = 9; // bump when files in public/brain change (the service worker never caches them, the browser does)

// minutes EAST of UTC (Prague winter = 60); the server clamps it to ±14 h and derives the local day itself
export const tzOffset = () => -new Date().getTimezoneOffset();

export async function startRound(game, level) {
  return pb.send('/api/kb/brain/start', { method: 'POST', body: { game, level, tzOffset: tzOffset() } });
}
export async function finishRound(id, { won, score, durationMs, hints }) {
  return pb.send('/api/kb/brain/finish', { method: 'POST', body: { id, won: !!won, score, durationMs, hints: Number(hints) || 0, tzOffset: tzOffset() } });
}
export async function loadSummary() {
  return pb.send(`/api/kb/brain/summary?tzOffset=${encodeURIComponent(tzOffset())}`, { method: 'GET' });
}

// Unit label after the score (seconds are already m:ss → no label).
// plural forms by the number (cs: 1 krok / 2 kroky / 5 kroků)
export const unitLabel = (t, game, n) => { const m = gameMeta(game); return !m || m.unit === 'seconds' ? '' : t(`unit.${m.unit}`, { count: Math.round(Number(n)) || 0 }); };

// Score as text: seconds → m:ss, guesses/correct/points → number (the unit label comes from unitLabel).
export function formatScore(game, score) {
  const m = gameMeta(game);
  const n = Number(score);
  if (!m || !isFinite(n)) return '—';
  if (m.unit === 'seconds') { const s = Math.max(0, Math.round(n)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  return String(Math.round(n));
}

// ---- Tests (owner's plan 18 Nov 2026): one static page public/brain/tests.html?test=<id>, results on the server
// (server/pb_hooks/brain-tests.pb.js — big5/work scored there). Keep ids in sync with brain-tests.js (tests/brain-tests-api.js).
// `ready: false` = the card says "coming soon" instead of a start button (for a test whose material is not ready yet).
export const TESTS = [
  { id: 'big5', Icon: Brain, minutes: 8, questions: 50 },
  { id: 'reason', Icon: Puzzle, minutes: 12, questions: 24, timed: true },
  { id: 'eq', Icon: HeartHandshake, minutes: 12, questions: 44 },
  { id: 'work', Icon: UsersRound, minutes: 7, questions: 38 },
];
export const TEST_IDS = TESTS.map((x) => x.id);
export const testMeta = (id) => TESTS.find((x) => x.id === id) || null;
export const TESTS_VERSION = 1; // bump when tests.html / tests-items.js change
export const BIG5_DIMS = ['E', 'A', 'C', 'S', 'O'];
export const WORK_ROLES = ['planner', 'driver', 'finisher', 'connector', 'explorer', 'critic'];
export const WORK_AXES = ['pace', 'together', 'pressure', 'motive'];
// maximum points per part (the page and the server clamp to the same numbers)
export const REASON_PARTS = { matrix: 8, series: 8, analogy: 8 };
export const EQ_PARTS = { faces: 18, situations: 10, self: 100 };   // self = a share in %

export async function startTest(test) {
  return pb.send('/api/kb/brain/test/start', { method: 'POST', body: { test, tzOffset: tzOffset() } });
}
export async function finishTest(id, { answers, scores, durationMs }) {
  return pb.send('/api/kb/brain/test/finish', { method: 'POST', body: { id, answers, scores: scores || undefined, durationMs, tzOffset: tzOffset() } });
}
export async function loadTestHistory() {
  return pb.send('/api/kb/brain/test/history', { method: 'GET' });
}
export async function shareWork(shared) {
  return pb.send('/api/kb/brain/test/share', { method: 'POST', body: { shared: !!shared } });
}
export async function loadTeam() {
  return pb.send('/api/kb/brain/test/team', { method: 'GET' });
}
// a 0–100 value in words: three bands (personality poles, roles) — 'low' < 35 ≤ 'mid' ≤ 65 < 'high'
export const band3 = (v) => (v < 35 ? 'low' : v > 65 ? 'high' : 'mid');
// a share of the maximum in five bands (reasoning, emotional intelligence) — indicative, no norms (owner 18 Nov 2026)
export const band5 = (got, max) => { const r = max > 0 ? got / max : 0; return r < 0.3 ? 1 : r < 0.5 ? 2 : r < 0.7 ? 3 : r < 0.88 ? 4 : 5; };
