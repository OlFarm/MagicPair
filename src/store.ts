import { useSyncExternalStore } from 'react';
import type { Tournament } from './engine/types';
import { uid } from './engine/util';

/** Постоянный игрок: один id на все турниры, по нему считается статистика. */
export interface RosterPlayer {
  id: string;
  name: string;
}

export interface AppState {
  roster: RosterPlayer[];
  tournaments: Tournament[];
}

// Всё хранилище спрятано за этим модулем: позже сюда можно добавить синхронизацию с сервером.
const KEY = 'podpair:v1';

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw) as Partial<AppState>;
      return { roster: data.roster ?? [], tournaments: data.tournaments ?? [] };
    }
  } catch {
    // Повреждённые или недоступные данные: начинаем с пустого состояния.
  }
  return { roster: [], tournaments: [] };
}

let state = load();
const listeners = new Set<() => void>();

function setState(next: AppState) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Хранилище недоступно (приватный режим): работаем в памяти.
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useAppState = () => useSyncExternalStore(subscribe, () => state);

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
