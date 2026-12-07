import type { Rng } from './util';

/** Счётчик жизней и кубики — отдельный инструмент для игры за столом, с турниром не связан. */

export interface LifePlayer {
  name: string;
  life: number;
}

export interface LifeGame {
  start: number;
  players: LifePlayer[];
}

export const LIFE_START_OPTIONS = [20, 30, 40] as const;
export const LIFE_PLAYERS_RANGE = { min: 2, max: 6 };

export function newLifeGame(count: number, start: number, names: string[] = []): LifeGame {
  const n = Math.min(LIFE_PLAYERS_RANGE.max, Math.max(LIFE_PLAYERS_RANGE.min, Math.round(count)));
  return {
    start,
    players: Array.from({ length: n }, (_, i) => ({ name: names[i] ?? `Игрок ${i + 1}`, life: start })),
  };
}

export function changeLife(g: LifeGame, index: number, delta: number): LifeGame {
  return { ...g, players: g.players.map((p, i) => (i === index ? { ...p, life: p.life + delta } : p)) };
}

export function renameLifePlayer(g: LifeGame, index: number, name: string): LifeGame {
  return { ...g, players: g.players.map((p, i) => (i === index ? { ...p, name } : p)) };
}

/** Новая партия с теми же игроками и стартовой жизнью. */
export const resetLife = (g: LifeGame): LifeGame => ({ ...g, players: g.players.map((p) => ({ ...p, life: g.start })) });

/** Бросок кубика: целое от 1 до sides включительно. */
export function rollDie(sides: number, rng: Rng = Math.random): number {
  return 1 + Math.floor(rng() * sides);
}
