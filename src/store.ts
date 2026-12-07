import { useSyncExternalStore } from 'react';
import { EMPTY_STATE, parseStored, type AppState, type RosterPlayer } from './backup';
import { LIFE_PLAYERS_RANGE, newLifeGame, type LifeGame } from './engine/life';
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

function loadLife(): LifeGame {
  try {
    const raw = localStorage.getItem(LIFE_KEY);
    if (raw) {
      const g = JSON.parse(raw) as LifeGame;
      const ok =
        typeof g?.start === 'number' &&
        Array.isArray(g.players) &&
        g.players.length >= LIFE_PLAYERS_RANGE.min &&
        g.players.length <= LIFE_PLAYERS_RANGE.max &&
        g.players.every((p) => typeof p?.name === 'string' && Number.isFinite(p.life));
      if (ok) return g;
    }
  } catch {
    // нет хранилища или мусор — начинаем новую партию
  }
  return newLifeGame(2, 20);
}

let life = loadLife();

export const useLifeGame = () => useSyncExternalStore(subscribe, () => life);

export function setLifeGame(next: LifeGame | ((g: LifeGame) => LifeGame)) {
  life = typeof next === 'function' ? next(life) : next;
  try {
    localStorage.setItem(LIFE_KEY, JSON.stringify(life));
  } catch {
    // без хранилища счёт живёт до закрытия вкладки
  }
  notify();
}
