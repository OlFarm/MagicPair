import { uid, type Rng } from './util';
import { tr } from '../i18n';

/**
 * Счётчик жизней для партии за столом. С турниром не связан.
 * Чистые функции: партия на входе, новая партия на выходе.
 */

export type CounterKind = 'poison' | 'energy' | 'experience' | 'rad' | 'custom';

export interface Counter {
  id: string;
  kind: CounterKind;
  /** Название — только у своего каунтера. */
  name?: string;
  value: number;
}

export interface LifePlayer {
  id: string;
  name: string;
  life: number;
  /** Налог командира: сколько раз командир возвращался в командную зону. */
  tax: number;
  /** Урон от командиров: id соперника → полученный от его командира урон. */
  cmdDamage: Record<string, number>;
  counters: Counter[];
}

export type DayNight = 'day' | 'night' | null;

export interface LifeGame {
  version: 2;
  start: number;
  players: LifePlayer[];
  /** id игрока-монарха или null. Монарх за столом всегда один. */
  monarch: string | null;
  /** id игрока с инициативой или null. */
  initiative: string | null;
  dayNight: DayNight;
  /** Шторм — заклинания, сыгранные за этот ход. */
  storm: number;
}

export const LIFE_START_OPTIONS = [20, 30, 40] as const;
export const LIFE_PLAYERS_RANGE = { min: 2, max: 6 };
/** Порог урона от одного командира, при котором игрок проигрывает. */
export const COMMANDER_LETHAL = 21;
export const POISON_LETHAL = 10;
export const MAX_NAME = 24;

// Геттеры: подпись берётся на текущем языке в момент показа.
export const COUNTER_LABEL: Record<Exclude<CounterKind, 'custom'>, string> = {
  get poison() {
    return tr('Яд');
  },
  get energy() {
    return tr('Энергия');
  },
  get experience() {
    return tr('Опыт');
  },
  get rad() {
    return tr('Радиация');
  },
};

const STANDARD: Exclude<CounterKind, 'custom'>[] = ['poison', 'energy', 'experience', 'rad'];
export const STANDARD_COUNTERS = STANDARD;

export const counterLabel = (c: Counter) => (c.kind === 'custom' ? (c.name ?? tr('Счётчик')) : COUNTER_LABEL[c.kind]);

function freshPlayer(i: number, start: number, name?: string): LifePlayer {
  return { id: `p${i + 1}`, name: name ?? tr('Игрок {n}', { n: i + 1 }), life: start, tax: 0, cmdDamage: {}, counters: [] };
}

export function newLifeGame(count: number, start: number, names: string[] = []): LifeGame {
  const n = Math.min(LIFE_PLAYERS_RANGE.max, Math.max(LIFE_PLAYERS_RANGE.min, Math.round(count)));
  return {
    version: 2,
    start,
    players: Array.from({ length: n }, (_, i) => freshPlayer(i, start, names[i])),
    monarch: null,
    initiative: null,
    dayNight: null,
    storm: 0,
  };
}

/** Новая партия с теми же игроками и стартовой жизнью. */
export const resetLife = (g: LifeGame): LifeGame =>
  newLifeGame(
    g.players.length,
    g.start,
    g.players.map((p) => p.name),
  );

/** Есть ли в партии хоть какой-то счёт, который жалко потерять. */
export function inProgress(g: LifeGame): boolean {
  return (
    g.players.some(
      (p) =>
        p.life !== g.start ||
        p.tax > 0 ||
        p.counters.length > 0 ||
        Object.values(p.cmdDamage).some((d) => d > 0),
    ) ||
    g.monarch !== null ||
    g.initiative !== null ||
    g.storm > 0
  );
}

function updatePlayer(g: LifeGame, id: string, fn: (p: LifePlayer) => LifePlayer): LifeGame {
  return { ...g, players: g.players.map((p) => (p.id === id ? fn(p) : p)) };
}

export const changeLife = (g: LifeGame, id: string, delta: number) =>
  updatePlayer(g, id, (p) => ({ ...p, life: p.life + delta }));

export const renamePlayer = (g: LifeGame, id: string, name: string) => {
  const clean = name.trim().slice(0, MAX_NAME);
  return clean ? updatePlayer(g, id, (p) => ({ ...p, name: clean })) : g;
};

/**
 * Урон от командира соперника. Это обычный урон, поэтому он сразу снимается и с жизни.
 * Урон не уходит ниже нуля; на жизнь переносится только то, что реально изменилось.
 */
export function commanderDamage(g: LifeGame, victimId: string, sourceId: string, delta: number): LifeGame {
  return updatePlayer(g, victimId, (p) => {
    const before = p.cmdDamage[sourceId] ?? 0;
    const after = Math.max(0, before + delta);
    return { ...p, life: p.life - (after - before), cmdDamage: { ...p.cmdDamage, [sourceId]: after } };
  });
}

export const changeTax = (g: LifeGame, id: string, delta: number) =>
  updatePlayer(g, id, (p) => ({ ...p, tax: Math.max(0, p.tax + delta) }));

/** Добавляет каунтер игроку. Стандартный — не больше одного каждого вида. */
export function addCounter(g: LifeGame, id: string, kind: CounterKind, name?: string, counterId = uid()): LifeGame {
  return updatePlayer(g, id, (p) => {
    if (kind !== 'custom' && p.counters.some((c) => c.kind === kind)) return p;
    const counter: Counter =
      kind === 'custom'
        ? { id: counterId, kind, name: (name ?? '').trim().slice(0, MAX_NAME) || tr('Счётчик'), value: 0 }
        : { id: kind, kind, value: 0 };
    return { ...p, counters: [...p.counters, counter] };
  });
}

export const changeCounter = (g: LifeGame, id: string, counterId: string, delta: number) =>
  updatePlayer(g, id, (p) => ({
    ...p,
    counters: p.counters.map((c) => (c.id === counterId ? { ...c, value: Math.max(0, c.value + delta) } : c)),
  }));

export const removeCounter = (g: LifeGame, id: string, counterId: string) =>
  updatePlayer(g, id, (p) => ({ ...p, counters: p.counters.filter((c) => c.id !== counterId) }));

/** Монарх и инициатива — у одного игрока за столом; повторное нажатие снимает. */
export const toggleMonarch = (g: LifeGame, id: string): LifeGame => ({ ...g, monarch: g.monarch === id ? null : id });
export const toggleInitiative = (g: LifeGame, id: string): LifeGame => ({
  ...g,
  initiative: g.initiative === id ? null : id,
});

/** Нет → день → ночь → день… Сбросить — отдельно. */
export const cycleDayNight = (g: LifeGame): LifeGame => ({ ...g, dayNight: g.dayNight === 'day' ? 'night' : 'day' });
export const clearDayNight = (g: LifeGame): LifeGame => ({ ...g, dayNight: null });

export const changeStorm = (g: LifeGame, delta: number): LifeGame => ({ ...g, storm: Math.max(0, g.storm + delta) });

export interface OutReason {
  out: boolean;
  /** Почему выбыл: для подписи на плитке. */
  why: string | null;
}

export function playerOut(g: LifeGame, p: LifePlayer): OutReason {
  if (p.life <= 0) return { out: true, why: tr('Жизнь закончилась') };
  const poison = p.counters.find((c) => c.kind === 'poison');
  if (poison && poison.value >= POISON_LETHAL) return { out: true, why: tr('{n} яда', { n: POISON_LETHAL }) };
  for (const [src, dmg] of Object.entries(p.cmdDamage)) {
    if (dmg >= COMMANDER_LETHAL) {
      const from = g.players.find((x) => x.id === src)?.name ?? tr('командира');
      return { out: true, why: tr('{n} урона от командира: {from}', { n: COMMANDER_LETHAL, from }) };
    }
  }
  return { out: false, why: null };
}

/** Бросок кубика: целое от 1 до sides включительно. */
export function rollDie(sides: number, rng: Rng = Math.random): number {
  return 1 + Math.floor(rng() * sides);
}

// ---------- Чтение сохранённой партии ----------

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === 'string';
const KINDS: CounterKind[] = [...STANDARD, 'custom'];

function isCounter(x: unknown): x is Counter {
  return (
    isObj(x) &&
    isStr(x.id) &&
    KINDS.includes(x.kind as CounterKind) &&
    isNum(x.value) &&
    (x.name === undefined || isStr(x.name))
  );
}

function isPlayer(x: unknown): x is LifePlayer {
  return (
    isObj(x) &&
    isStr(x.id) &&
    isStr(x.name) &&
    isNum(x.life) &&
    isNum(x.tax) &&
    isObj(x.cmdDamage) &&
    Object.values(x.cmdDamage).every(isNum) &&
    Array.isArray(x.counters) &&
    x.counters.every(isCounter)
  );
}

const okCount = (n: number) => n >= LIFE_PLAYERS_RANGE.min && n <= LIFE_PLAYERS_RANGE.max;

/**
 * Разбирает сохранённую партию. Понимает и старый формат (только имя и жизнь) —
 * переводит его в новый, сохраняя счёт. null — данные не читаются.
 */
export function parseLifeGame(x: unknown): LifeGame | null {
  if (!isObj(x) || !isNum(x.start) || !Array.isArray(x.players) || !okCount(x.players.length)) return null;

  if (x.version === undefined) {
    // Формат первой версии счётчика: { start, players: [{ name, life }] }.
    const old = x.players;
    if (!old.every((p) => isObj(p) && isStr(p.name) && isNum(p.life))) return null;
    const g = newLifeGame(
      old.length,
      x.start,
      old.map((p) => (p as { name: string }).name),
    );
    return { ...g, players: g.players.map((p, i) => ({ ...p, life: (old[i] as { life: number }).life })) };
  }

  if (x.version !== 2 || !x.players.every(isPlayer)) return null;
  const ids = new Set((x.players as LifePlayer[]).map((p) => p.id));
  const holder = (v: unknown) => (isStr(v) && ids.has(v) ? v : null);
  return {
    version: 2,
    start: x.start,
    players: x.players as LifePlayer[],
    monarch: holder(x.monarch),
    initiative: holder(x.initiative),
    dayNight: x.dayNight === 'day' || x.dayNight === 'night' ? x.dayNight : null,
    storm: isNum(x.storm) ? Math.max(0, x.storm) : 0,
  };
}
