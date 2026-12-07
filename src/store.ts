import { useSyncExternalStore } from 'react';
import { backupFileName, EMPTY_STATE, parseStored, serializeBackup, type AppState, type RosterPlayer } from './backup';
import { newLifeGame, parseLifeGame, type LifeGame } from './engine/life';
import type { Tournament } from './engine/types';
import { uid } from './engine/util';
import { getLang, setLang, subscribeLang, tr, type Lang } from './i18n';

export type { AppState, RosterPlayer } from './backup';

// ---------- Язык интерфейса ----------
// Читается первым: от языка зависят и подписи, которые создаются при загрузке (имена в счётчике жизней).

const LANG_KEY = 'podpair:lang';

function loadLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'ru' || saved === 'en') return saved;
    // Выбора ещё не было. Если турниры уже есть — человек пользовался русской версией, её и оставляем.
    if (localStorage.getItem('podpair:v1') !== null) return 'ru';
  } catch {
    // хранилище недоступно — решаем по языку браузера
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'ru';
  return /^(ru|uk|be|kk)\b/.test(nav) ? 'ru' : 'en';
}

function applyLang(l: Lang) {
  setLang(l);
  if (typeof document !== 'undefined') document.documentElement.lang = l;
}

applyLang(loadLang());

/** Переключает язык и запоминает выбор на устройстве. */
export function chooseLang(l: Lang) {
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    // не запомнится, но переключится до закрытия вкладки
  }
  applyLang(l);
  // Имена «Игрок 1» / «Player 1», которые счётчик дал сам, переводим; свои имена не трогаем.
  const renamed = life.players.map((p) => {
    const n = p.name.match(/^(?:Игрок|Player) (\d+)$/)?.[1];
    return n ? { ...p, name: tr('Игрок {n}', { n }) } : p;
  });
  if (renamed.some((p, i) => p !== life.players[i])) saveLife({ ...life, players: renamed });
}

export const useLang = () => useSyncExternalStore(subscribeLang, getLang);

// Всё хранилище спрятано за этим модулем: позже сюда можно добавить синхронизацию с сервером.
const KEY = 'podpair:v1';
/** Сюда откладываются данные, которые не удалось прочитать, чтобы их не затёрло первое же сохранение. */
const BROKEN_KEY = 'podpair:v1:broken';

/**
 * ok          — всё в порядке;
 * recovered   — сохранённые данные повреждены, их копия отложена в BROKEN_KEY;
 * unavailable — хранилище браузера недоступно (приватный режим, запрет сайта): данные живут до закрытия вкладки.
 */
export type StorageStatus = 'ok' | 'recovered' | 'unavailable';

let status: StorageStatus = 'ok';

function load(): AppState {
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    status = 'unavailable';
    return EMPTY_STATE;
  }
  if (raw === null) return EMPTY_STATE;
  const parsed = parseStored(raw);
  if (parsed) return parsed;
  // Данные есть, но не читаются. Раньше здесь начиналось пустое состояние, и первое же
  // действие пользователя навсегда затирало историю. Теперь сначала откладываем копию.
  try {
    if (localStorage.getItem(BROKEN_KEY) === null) localStorage.setItem(BROKEN_KEY, raw);
    status = 'recovered';
  } catch {
    status = 'unavailable';
  }
  return EMPTY_STATE;
}

let state = load();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function setState(next: AppState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    status = 'unavailable';
  }
  notify();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// Приложение может быть открыто дважды (вкладка и установленное приложение). Каждая копия пишет
// состояние целиком, поэтому без этой подписки отставшая вкладка затирала свежие результаты соседней.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.storageArea !== localStorage) return;
    if (e.key === KEY || e.key === null) {
      if (e.key === KEY && e.newValue !== null) {
        const parsed = parseStored(e.newValue);
        if (!parsed) return; // сосед записал что-то нечитаемое — остаёмся при своих данных
        state = parsed;
      } else {
        state = EMPTY_STATE;
      }
      notify();
    }
    if (e.key === LIFE_KEY && e.newValue !== null) {
      try {
        const g = parseLifeGame(JSON.parse(e.newValue));
        if (!g) return;
        life = g;
        lifeUndo = [];
        notify();
      } catch {
        // мусор от соседа не берём
      }
    }
  });
}

export const useAppState = () => useSyncExternalStore(subscribe, () => state);
export const useStorageStatus = () => useSyncExternalStore(subscribe, () => status);

export const getAppState = () => state;

/** Отложенные повреждённые данные (сырой текст), если они есть. */
export function getBrokenData(): string | null {
  try {
    return localStorage.getItem(BROKEN_KEY);
  } catch {
    return null;
  }
}

/** Убирает отложенные повреждённые данные после того, как пользователь их сохранил или отказался. */
export function dismissBrokenData() {
  try {
    localStorage.removeItem(BROKEN_KEY);
  } catch {
    // нечего убирать
  }
  if (status === 'recovered') status = 'ok';
  notify();
}

/** Заменяет все данные на устройстве данными из копии. */
export function replaceAppState(next: AppState) {
  setState(next);
}

const norm = (s: string) => s.trim().toLocaleLowerCase();

/** Возвращает игрока из общего списка по имени или заводит нового. */
export function ensureRosterPlayer(name: string): RosterPlayer {
  const found = state.roster.find((p) => norm(p.name) === norm(name));
  if (found) return found;
  const player = { id: uid(), name: name.trim() };
  setState({ ...state, roster: [...state.roster, player] });
  return player;
}

export function addTournament(t: Tournament) {
  setState({ ...state, tournaments: [t, ...state.tournaments] });
}

export function updateTournament(id: string, fn: (t: Tournament) => Tournament) {
  setState({ ...state, tournaments: state.tournaments.map((t) => (t.id === id ? fn(t) : t)) });
}

export function deleteTournament(id: string) {
  setState({ ...state, tournaments: state.tournaments.filter((t) => t.id !== id) });
}

// ---------- Счётчик жизней ----------
// Отдельный ключ: партия за столом — не турнир, в копию и статистику она не попадает.
// Хранится, чтобы счёт не пропал при случайной перезагрузке или блокировке телефона.

const LIFE_KEY = 'podpair:life';
const LIFE_SETTINGS_KEY = 'podpair:life-settings';
/** Сколько последних действий можно отменить. Хранятся только в памяти. */
const UNDO_LIMIT = 50;

function loadLife(): LifeGame {
  try {
    const raw = localStorage.getItem(LIFE_KEY);
    const g = raw ? parseLifeGame(JSON.parse(raw)) : null;
    if (g) return g;
  } catch {
    // нет хранилища или мусор — начинаем новую партию
  }
  return newLifeGame(2, 20);
}

let life = loadLife();
let lifeUndo: LifeGame[] = [];

export const useLifeGame = () => useSyncExternalStore(subscribe, () => life);
export const useCanUndoLife = () => useSyncExternalStore(subscribe, () => lifeUndo.length > 0);

function saveLife(next: LifeGame) {
  life = next;
  try {
    localStorage.setItem(LIFE_KEY, JSON.stringify(life));
  } catch {
    // без хранилища счёт живёт до закрытия вкладки
  }
  notify();
}

/** Меняет партию и запоминает прежнее состояние, чтобы ошибочный тап можно было отменить. */
export function setLifeGame(next: LifeGame | ((g: LifeGame) => LifeGame)) {
  const value = typeof next === 'function' ? next(life) : next;
  if (value === life) return;
  lifeUndo = [...lifeUndo.slice(-(UNDO_LIMIT - 1)), life];
  saveLife(value);
}

export function undoLife() {
  const prev = lifeUndo.at(-1);
  if (!prev) return;
  lifeUndo = lifeUndo.slice(0, -1);
  saveLife(prev);
}

/**
 * always — экран не гаснет, пока открыт счётчик;
 * idle   — не гаснет, пока по нему тапают, и отпускает через 5 минут без касаний;
 * never  — экран гаснет как обычно, по настройкам телефона.
 */
export type ScreenMode = 'always' | 'idle' | 'never';

/**
 * Фон стола в счётчике — базовые земли в тёмных оттенках пяти цветов. Все фоны статичные;
 * wastes («Пустошь») — чисто чёрный, самый экономный на OLED. По умолчанию — forest, зелёное сукно.
 */
export type LifeBg = 'forest' | 'plains' | 'island' | 'swamp' | 'mountain' | 'wastes';
/** Вид плиток игроков: line — цветной контур, fill — заливка цветом игрока, bare — без рамок. */
export type LifeTiles = 'line' | 'fill' | 'bare';

export interface LifeSettings {
  screen: ScreenMode;
  bg: LifeBg;
  tiles: LifeTiles;
}

const SCREEN_MODES: ScreenMode[] = ['always', 'idle', 'never'];
export const LIFE_BGS: LifeBg[] = ['forest', 'plains', 'island', 'swamp', 'mountain', 'wastes'];
export const LIFE_TILES: LifeTiles[] = ['line', 'fill', 'bare'];

function loadLifeSettings(): LifeSettings {
  const settings: LifeSettings = { screen: 'idle', bg: 'forest', tiles: 'line' };
  try {
    // Старые настройки (только screen) читаются как есть: новые поля получают умолчания.
    const raw = JSON.parse(localStorage.getItem(LIFE_SETTINGS_KEY) ?? 'null');
    if (SCREEN_MODES.includes(raw?.screen)) settings.screen = raw.screen;
    if (LIFE_BGS.includes(raw?.bg)) settings.bg = raw.bg;
    if (LIFE_TILES.includes(raw?.tiles)) settings.tiles = raw.tiles;
  } catch {
    // по умолчанию
  }
  return settings;
}

let lifeSettings = loadLifeSettings();

export const useLifeSettings = () => useSyncExternalStore(subscribe, () => lifeSettings);

export function setLifeSettings(patch: Partial<LifeSettings>) {
  const next = { ...lifeSettings, ...patch };
  lifeSettings = next;
  try {
    localStorage.setItem(LIFE_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // настройка живёт до закрытия вкладки
  }
  notify();
}

// ---------- Сохранность данных ----------
// Отдельный ключ: это настройка устройства, а не турнирные данные, в копию она не попадает.
// keep — пользователь хочет хранить историю: просим браузер не удалять данные и напоминаем о копии;
// once — «только на один раз»: ничего не просим и не напоминаем; null — ещё не спрашивали.

const SAFETY_KEY = 'podpair:safety';

export type SafetyMode = 'keep' | 'once';
/** granted — браузер обещал не удалять данные сам; denied — не обещал; unsupported — не умеет. */
export type PersistState = 'unknown' | 'granted' | 'denied' | 'unsupported';

export interface Safety {
  mode: SafetyMode | null;
  /** Когда последний раз сохраняли копию в файл (мс). */
  lastBackup: number | null;
  persist: PersistState;
}

function loadSafety(): Safety {
  const empty: Safety = { mode: null, lastBackup: null, persist: 'unknown' };
  try {
    const raw = localStorage.getItem(SAFETY_KEY);
    if (!raw) return empty;
    const s = JSON.parse(raw) as Partial<Safety>;
    return {
      ...empty,
      mode: s.mode === 'keep' || s.mode === 'once' ? s.mode : null,
      lastBackup: typeof s.lastBackup === 'number' ? s.lastBackup : null,
    };
  } catch {
    return empty;
  }
}

let safety = loadSafety();

function setSafety(patch: Partial<Safety>) {
  safety = { ...safety, ...patch };
  try {
    // persist не храним: его каждый раз спрашиваем у браузера заново.
    localStorage.setItem(SAFETY_KEY, JSON.stringify({ mode: safety.mode, lastBackup: safety.lastBackup }));
  } catch {
    // без хранилища настройка живёт до закрытия вкладки
  }
  notify();
}

export const useSafety = () => useSyncExternalStore(subscribe, () => safety);

/** Узнаёт у браузера, защищены ли данные; при ask=true просит защиту (Safari требует просить при каждом запуске). */
async function refreshPersist(ask: boolean) {
  const s = typeof navigator !== 'undefined' ? navigator.storage : undefined;
  if (!s?.persisted) {
    setSafety({ persist: 'unsupported' });
    return;
  }
  try {
    let ok = await s.persisted();
    if (!ok && ask && s.persist) ok = await s.persist();
    setSafety({ persist: ok ? 'granted' : 'denied' });
  } catch {
    setSafety({ persist: 'unsupported' });
  }
}

export function setSafetyMode(mode: SafetyMode) {
  setSafety({ mode });
  void refreshPersist(mode === 'keep');
}

export function markBackupSaved() {
  setSafety({ lastBackup: Date.now() });
}

/** Скачивает копию всех турниров и запоминает, когда это было. */
export function saveBackupFile(download: (name: string, text: string) => void) {
  download(backupFileName(), serializeBackup(state));
  markBackupSaved();
}

void refreshPersist(safety.mode === 'keep');
