import { compareStandings, computeStandings, type Standing } from './standings';
import { activePlayerCount, isRoundComplete } from './tournament';
import { shuffle, type Rng } from './util';
import { tr } from '../i18n';
import type { Format, Playoff, Result, Round, Table, Tournament } from './types';

/** Размеры плей-оффа: в драфте — сетка на выбывание, в Commander — один финальный стол. */
export const PLAYOFF_SIZES: Record<Format, number[]> = { draft: [2, 4, 8], commander: [3, 4] };

/** Порядок посевов в первом раунде сетки: 1 и 2 встречаются только в финале. */
const BRACKET: Record<number, number[][]> = {
  2: [[1, 2]],
  4: [
    [1, 4],
    [2, 3],
  ],
  8: [
    [1, 8],
    [4, 5],
    [2, 7],
    [3, 6],
  ],
};

/** Швейцарка закончена: все раунды сыграны, плей-офф ещё не начат. */
export function swissComplete(t: Tournament): boolean {
  const last = t.rounds.at(-1);
  return !!last && t.rounds.length >= t.totalRounds && t.rounds.every(isRoundComplete);
}

/** Какие размеры плей-оффа доступны прямо сейчас (пусто — предлагать нечего). */
export function playoffSizes(t: Tournament): number[] {
  if (t.finished || t.playoff || !swissComplete(t)) return [];
  const active = activePlayerCount(t);
  return PLAYOFF_SIZES[t.format].filter((n) => n <= active);
}

/** Варианты плей-оффа для заданного числа игроков (без «нет»). */
export const playoffOptions = (format: Format, players: number) => PLAYOFF_SIZES[format].filter((n) => n <= players);

/**
 * Плей-офф, выбранный при создании турнира, если его можно начать сейчас.
 * Если после дропов игроков меньше, чем мест в топе, берётся ближайший меньший размер.
 */
export function plannedPlayoff(t: Tournament): number | null {
  if (!t.playoffSize) return null;
  const fits = playoffSizes(t).filter((n) => n <= t.playoffSize!);
  return fits.length ? fits[fits.length - 1] : null;
}

/** Победитель стола плей-оффа или null, если победителя нет (ещё не сыграно или ничья). */
export function tableWinner(tb: Table): string | null {
  const r = tb.result;
  if (!r) return null;
  if (r.kind === 'bye') return tb.playerIds[0];
  if (r.kind === 'pod') return r.winnerId;
  if (r.wins[0] === r.wins[1]) return null;
  return tb.playerIds[r.wins[0] > r.wins[1] ? 0 : 1];
}

/** В раунде плей-оффа у каждого стола есть победитель. */
export const playoffRoundDecided = (r: Round) => r.tables.every((tb) => tableWinner(tb) !== null);

/** Чемпион плей-оффа или null, если плей-офф не начат или не доигран. */
export function playoffChampion(t: Tournament): string | null {
  const last = t.playoff?.rounds.at(-1);
  if (!last || last.tables.length !== 1) return null;
  return tableWinner(last.tables[0]);
}

/** Нужен ли ещё раунд плей-оффа: текущий решён, а победителей больше одного. */
export function canAdvancePlayoff(t: Tournament): boolean {
  const last = t.playoff?.rounds.at(-1);
  return !t.finished && !!last && playoffRoundDecided(last) && last.tables.length > 1;
}

function makeRound(number: number, groups: string[][]): Round {
  return { number, tables: groups.map((playerIds, i) => ({ number: i + 1, playerIds, result: null })) };
}

/** Начинает плей-офф: берёт лучших активных игроков швейцарки в порядке мест. */
export function startPlayoff(t: Tournament, size: number, rng: Rng = Math.random): Tournament {
  if (!playoffSizes(t).includes(size)) return t;
  // Полностью равные игроки делят место; кто из них пройдёт в топ при равенстве на границе — решает жребий,
  // а не алфавит.
  const seeds = shuffle(
    computeStandings(t).filter((s) => !s.dropped),
    rng,
  )
    .sort((a, b) => a.rank - b.rank)
    .slice(0, size)
    .map((s) => s.playerId);
  const groups =
    t.format === 'commander' ? [seeds] : BRACKET[size].map(([a, b]) => [seeds[a - 1], seeds[b - 1]]);
  const playoff: Playoff = { seeds, rounds: [makeRound(1, groups)] };
  // Таймер швейцарки к плей-оффу не относится.
  const { roundTimer: _, ...rest } = t;
  return { ...rest, playoff };
}

/** Следующий раунд сетки: победители соседних столов играют между собой. */
export function advancePlayoff(t: Tournament): Tournament {
  if (!t.playoff || !canAdvancePlayoff(t)) return t;
  const last = t.playoff.rounds.at(-1)!;
  const winners = last.tables.map((tb) => tableWinner(tb)!);
  const groups: string[][] = [];
  for (let i = 0; i < winners.length; i += 2) groups.push([winners[i], winners[i + 1]]);
  const round = makeRound(last.number + 1, groups);
  return { ...t, playoff: { ...t.playoff, rounds: [...t.playoff.rounds, round] } };
}

export function setPlayoffResult(t: Tournament, roundNumber: number, tableNumber: number, result: Result | null): Tournament {
  if (!t.playoff) return t;
  const rounds = t.playoff.rounds.map((r) =>
    r.number !== roundNumber
      ? r
      : { ...r, tables: r.tables.map((tb) => (tb.number === tableNumber ? { ...tb, result } : tb)) },
  );
  return { ...t, playoff: { ...t.playoff, rounds } };
}

/** Отменяет последний раунд плей-оффа; если он был первым — плей-офф целиком. */
export function undoPlayoffRound(t: Tournament): Tournament {
  if (!t.playoff) return t;
  const rounds = t.playoff.rounds.slice(0, -1);
  if (rounds.length === 0) {
    const { playoff: _, ...rest } = t;
    return { ...rest, finished: false };
  }
  return { ...t, finished: false, playoff: { ...t.playoff, rounds } };
}

/** Название стадии по числу столов в раунде сетки. */
export function stageLabel(tables: number, format: Format): string {
  if (format === 'commander') return tr('Финальный стол');
  if (tables === 1) return tr('Финал');
  if (tables === 2) return tr('Полуфинал');
  return tr('Четвертьфинал');
}

/**
 * Итоговые места с учётом плей-оффа. Пока плей-офф не доигран — места швейцарки.
 * Дальше: чемпион, финалист, проигравшие в полуфинале, в четвертьфинале — внутри каждой
 * группы по месту в швейцарке. Остальные идут следом в порядке швейцарки.
 */
export function finalStandings(t: Tournament): Standing[] {
  const swiss = computeStandings(t);
  const champion = playoffChampion(t);
  if (!t.playoff || !champion) return swiss;

  const swissPos = new Map(swiss.map((s, i) => [s.playerId, i]));
  const bySwiss = (ids: string[]) => [...ids].sort((a, b) => swissPos.get(a)! - swissPos.get(b)!);
  const order: string[] = [champion];
  // Идём от финала к первому раунду: проигравшие более поздних стадий стоят выше.
  for (const r of [...t.playoff.rounds].reverse()) {
    const losers = r.tables.flatMap((tb) => tb.playerIds.filter((id) => id !== tableWinner(tb)));
    order.push(...bySwiss(losers));
  }
  const inPlayoff = new Set(order);
  const byId = new Map(swiss.map((s) => [s.playerId, s]));
  const top = order.map((id, i) => ({ ...byId.get(id)!, rank: i + 1 }));
  const rest = swiss.filter((s) => !inPlayoff.has(s.playerId)).map((s) => ({ ...s }));
  // За пределами плей-оффа полностью равные по-прежнему делят место.
  rest.forEach((s, i) => {
    const prev = rest[i - 1];
    s.rank = prev && compareStandings(prev, s) === 0 ? prev.rank : top.length + i + 1;
  });
  return [...top, ...rest];
}
