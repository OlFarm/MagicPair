import { tr } from './i18n';
import type { Format, Player, Result, Round, Table, Tournament } from './engine/types';

/**
 * Проверка и упаковка данных приложения. Чистые функции без localStorage и DOM:
 * их используют и чтение хранилища, и импорт файла с копией.
 */

export interface RosterPlayer {
  id: string;
  name: string;
}

export interface AppState {
  roster: RosterPlayer[];
  tournaments: Tournament[];
}

export const EMPTY_STATE: AppState = { roster: [], tournaments: [] };

/** Метка файла копии, чтобы не принять за копию чужой JSON. */
const BACKUP_APP = 'podpair'; // внутренняя метка формата копии, не менять: по ней читаются старые файлы
const BACKUP_VERSION = 1;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isStr = (x: unknown): x is string => typeof x === 'string';
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isArr = (x: unknown): x is unknown[] => Array.isArray(x);

function isRosterPlayer(x: unknown): x is RosterPlayer {
  return isObj(x) && isStr(x.id) && isStr(x.name);
}

function isPlayer(x: unknown): x is Player {
  return isObj(x) && isStr(x.id) && isStr(x.name) && typeof x.dropped === 'boolean';
}

function isResult(x: unknown): x is Result {
  if (!isObj(x)) return false;
  if (x.kind === 'bye') return true;
  if (x.kind === 'pod') return x.winnerId === null || isStr(x.winnerId);
  if (x.kind === 'duel')
    return isArr(x.wins) && x.wins.length === 2 && x.wins.every(isNum) && (x.draws === undefined || isNum(x.draws));
  return false;
}

function isTable(x: unknown): x is Table {
  return (
    isObj(x) &&
    isNum(x.number) &&
    isArr(x.playerIds) &&
    x.playerIds.every(isStr) &&
    (x.result === null || isResult(x.result))
  );
}

function isRound(x: unknown): x is Round {
  return isObj(x) && isNum(x.number) && isArr(x.tables) && x.tables.every(isTable);
}

const FORMATS: Format[] = ['draft', 'commander'];

const isNumOrNull = (x: unknown) => x === null || isNum(x);

function isStopwatch(x: unknown): boolean {
  return isObj(x) && isNumOrNull(x.startedAt) && isNum(x.elapsedMs);
}

function isRoundTimer(x: unknown): boolean {
  return isObj(x) && isNum(x.round) && isNum(x.durationMs) && isNumOrNull(x.endsAt) && isNum(x.remainingMs);
}

function isPlayoff(x: unknown): boolean {
  return isObj(x) && isArr(x.seeds) && x.seeds.every(isStr) && isArr(x.rounds) && x.rounds.every(isRound);
}

function isTournament(x: unknown): x is Tournament {
  return (
    isObj(x) &&
    isStr(x.id) &&
    isStr(x.name) &&
    FORMATS.includes(x.format as Format) &&
    isNum(x.createdAt) &&
    isArr(x.players) &&
    x.players.every(isPlayer) &&
    isArr(x.seating) &&
    x.seating.every(isStr) &&
    isNum(x.totalRounds) &&
    isArr(x.rounds) &&
    x.rounds.every(isRound) &&
    isObj(x.scoring) &&
    isNum(x.scoring.win) &&
    isNum(x.scoring.draw) &&
    isNum(x.scoring.loss) &&
    typeof x.finished === 'boolean' &&
    // Поля таймеров появились позже: в старых данных их нет, и это нормально.
    (x.draftClock === undefined || isStopwatch(x.draftClock)) &&
    (x.roundTimer === undefined || isRoundTimer(x.roundTimer)) &&
    (x.roundMinutes === undefined || isNum(x.roundMinutes)) &&
    (x.playoff === undefined || isPlayoff(x.playoff)) &&
    (x.playoffSize === undefined || isNum(x.playoffSize))
  );
}

/**
 * Проверяет, что данные турнира согласованы между собой: за столами сидят только игроки этого турнира,
 * а результат подходит столу. Без этого файл правильной формы, но с «чужим» id, ронял приложение целиком.
 */
function isConsistent(t: Tournament): boolean {
  const ids = new Set(t.players.map((p) => p.id));
  if (ids.size !== t.players.length) return false;
  const known = (list: string[]) => list.every((id) => ids.has(id));
  const tableOk = (tb: Table) => {
    if (tb.playerIds.length === 0 || !known(tb.playerIds)) return false;
    if (new Set(tb.playerIds).size !== tb.playerIds.length) return false;
    const r = tb.result;
    if (!r) return true;
    if (r.kind === 'bye') return tb.playerIds.length === 1;
    if (r.kind === 'duel') return tb.playerIds.length === 2 && r.wins.every((w) => w >= 0) && (r.draws ?? 0) >= 0;
    return r.winnerId === null || tb.playerIds.includes(r.winnerId);
  };
  const roundsOk = (rounds: Round[]) => rounds.every((r) => r.tables.every(tableOk));
  if (!known(t.seating) || !roundsOk(t.rounds)) return false;
  if (t.playoff && (!known(t.playoff.seeds) || t.playoff.rounds.length === 0 || !roundsOk(t.playoff.rounds))) return false;
  return true;
}

/** Проверяет форму данных. Возвращает null, если хоть что-то не так: частично битые данные не принимаем. */
export function validateState(x: unknown): AppState | null {
  if (!isObj(x)) return null;
  const roster = x.roster ?? [];
  const tournaments = x.tournaments ?? [];
  if (!isArr(roster) || !roster.every(isRosterPlayer)) return null;
  if (!isArr(tournaments) || !tournaments.every(isTournament)) return null;
  if (!tournaments.every(isConsistent)) return null;
  return { roster, tournaments };
}

/** Разбирает строку из хранилища. null — строка повреждена. */
export function parseStored(raw: string): AppState | null {
  try {
    return validateState(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Текст файла копии. */
export function serializeBackup(state: AppState, now = Date.now()): string {
  return JSON.stringify(
    { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now, roster: state.roster, tournaments: state.tournaments },
    null,
    2,
  );
}

export type BackupParse = { ok: true; state: AppState } | { ok: false; error: string };

/** Разбирает файл копии и объясняет по-русски, что не так. */
export function parseBackup(text: string): BackupParse {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: tr('Файл не читается: это не копия MagicPair или он повреждён.') };
  }
  if (!isObj(data) || data.app !== BACKUP_APP) {
    return { ok: false, error: tr('Это не файл копии MagicPair.') };
  }
  if (!isNum(data.version) || data.version > BACKUP_VERSION) {
    return { ok: false, error: tr('Копия сделана в более новой версии приложения. Обновите приложение и попробуйте снова.') };
  }
  const state = validateState(data);
  if (!state) return { ok: false, error: tr('Файл копии повреждён: данные турниров не читаются.') };
  return { ok: true, state };
}

/** Имя файла копии: magicpair-2026-12-07.json */
export function backupFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `magicpair-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}
