import { useSyncExternalStore } from 'react';
import { EMPTY_STATE, parseStored, type AppState, type RosterPlayer } from './backup';
import { newLifeGame, parseLifeGame, type LifeGame } from './engine/life';
import type { Tournament } from './engine/types';
import { uid } from './engine/util';

export type { AppState, RosterPlayer } from './backup';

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

export interface LifeSettings {
  screen: ScreenMode;
}

const SCREEN_MODES: ScreenMode[] = ['always', 'idle', 'never'];

function loadLifeSettings(): LifeSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(LIFE_SETTINGS_KEY) ?? 'null');
    if (SCREEN_MODES.includes(raw?.screen)) return { screen: raw.screen };
  } catch {
    // по умолчанию
  }
  return { screen: 'idle' };
}

let lifeSettings = loadLifeSettings();

export const useLifeSettings = () => useSyncExternalStore(subscribe, () => lifeSettings);

export function setLifeSettings(next: LifeSettings) {
  lifeSettings = next;
  try {
    localStorage.setItem(LIFE_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // настройка живёт до закрытия вкладки
  }
  notify();
}
