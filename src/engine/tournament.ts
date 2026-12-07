import { chunkPods, commanderPods, draftFirstRound, swissPairs } from './pairing';
import { computeStandings } from './standings';
import { DEFAULT_SCORING, MIN_PLAYERS, type Format, type Result, type Round, type Scoring, type Table, type Tournament } from './types';
import { pairKey, shuffle, uid, type Rng } from './util';

export interface NewTournament {
  name: string;
  format: Format;
  /** Игроки из общего списка: id сохраняется между турнирами, на нём держится статистика. */
  players: { id: string; name: string }[];
  totalRounds: number;
  scoring?: Scoring;
  /** Топ-N плей-оффа, 0 или нет — без плей-оффа. */
  playoffSize?: number;
}

export function recommendedRounds(format: Format, playerCount: number): number {
  if (format === 'commander') return 3;
  return Math.max(1, Math.ceil(Math.log2(Math.max(2, playerCount))));
}

export function createTournament(input: NewTournament, rng: Rng = Math.random): Tournament {
  const players = input.players.map((p) => ({ id: p.id, name: p.name, dropped: false }));
  const t: Tournament = {
    id: uid(),
    name: input.name,
    format: input.format,
    createdAt: Date.now(),
    players,
    seating: shuffle(
      players.map((p) => p.id),
      rng,
    ),
    totalRounds: input.totalRounds,
    rounds: [],
    scoring: input.scoring ?? DEFAULT_SCORING[input.format],
    finished: false,
    ...(input.playoffSize ? { playoffSize: input.playoffSize } : {}),
  };
  // В драфте сначала показываем рассадку; в Commander рассадка — это и есть столы раунда 1.
  return input.format === 'commander' ? startNextRound(t, rng) : t;
}

export function reshuffleSeating(t: Tournament, rng: Rng = Math.random): Tournament {
  if (t.rounds.length > 0) return t;
  return { ...t, seating: shuffle(t.seating, rng) };
}

function playedPairs(t: Tournament): Set<string> {
  const set = new Set<string>();
  for (const r of t.rounds)
    for (const tb of r.tables)
      for (let i = 0; i < tb.playerIds.length; i++)
        for (let j = i + 1; j < tb.playerIds.length; j++) set.add(pairKey(tb.playerIds[i], tb.playerIds[j]));
  return set;
}

function byeSet(t: Tournament): Set<string> {
  const set = new Set<string>();
  for (const r of t.rounds) for (const tb of r.tables) if (tb.playerIds.length === 1) set.add(tb.playerIds[0]);
  return set;
}

export const isRoundComplete = (r: Round) => r.tables.every((tb) => tb.result !== null);

/** Столы без результата во всех раундах швейцарки, не только в последнем. */
export function missingResults(t: Tournament): { round: number; table: number }[] {
  return t.rounds.flatMap((r) => r.tables.filter((tb) => tb.result === null).map((tb) => ({ round: r.number, table: tb.number })));
}

export const activePlayerCount = (t: Tournament) => t.players.filter((p) => !p.dropped).length;

/** Хватает ли активных игроков на раунд: драфт — от 2, Commander — от 3. */
export const enoughPlayers = (t: Tournament) => activePlayerCount(t) >= MIN_PLAYERS[t.format];

export function canStartNextRound(t: Tournament): boolean {
  if (t.finished || t.rounds.length >= t.totalRounds || !enoughPlayers(t)) return false;
  // Результат прошлого раунда можно снять при правке — пока он пуст, дальше не идём.
  return missingResults(t).length === 0;
}

export function startNextRound(t: Tournament, rng: Rng = Math.random): Tournament {
  // Без этой проверки 0 активных давали пустой раунд, а один игрок в Commander — бай на 5 очков.
  if (!enoughPlayers(t)) return t;
  const active = new Set(t.players.filter((p) => !p.dropped).map((p) => p.id));
  const number = t.rounds.length + 1;
  let groups: string[][];

  if (number === 1) {
    const seated = t.seating.filter((id) => active.has(id));
    groups = t.format === 'draft' ? draftFirstRound(seated) : chunkPods(seated);
  } else {
    const points = new Map(computeStandings(t).map((s) => [s.playerId, s.points]));
    // Перемешиваем перед сортировкой, чтобы порядок среди равных по очкам был случайным.
    const ranked = shuffle([...active], rng).sort((a, b) => points.get(b)! - points.get(a)!);
    groups =
      t.format === 'draft'
        ? swissPairs(ranked, playedPairs(t), byeSet(t))
        : commanderPods(ranked, points, playedPairs(t)).map((pod) => shuffle(pod, rng));
  }

  groups.sort((a, b) => Number(a.length === 1) - Number(b.length === 1));
  const round: Round = {
    number,
    tables: groups.map((playerIds, i) => ({
      number: i + 1,
      playerIds,
      result: playerIds.length === 1 ? { kind: 'bye' } : null,
    })),
  };
  return { ...t, rounds: [...t.rounds, round] };
}

export function setResult(t: Tournament, roundNumber: number, tableNumber: number, result: Result | null): Tournament {
  return {
    ...t,
    rounds: t.rounds.map((r) =>
      r.number !== roundNumber
        ? r
        : { ...r, tables: r.tables.map((tb) => (tb.number === tableNumber ? { ...tb, result } : tb)) },
    ),
  };
}

export function toggleDrop(t: Tournament, playerId: string): Tournament {
  return { ...t, players: t.players.map((p) => (p.id === playerId ? { ...p, dropped: !p.dropped } : p)) };
}

/** Отменяет последний раунд целиком (например, если паринги сделали по ошибке). */
export function undoLastRound(t: Tournament): Tournament {
  if (t.playoff) return t; // сначала отменяется плей-офф (undoPlayoffRound)
  // Таймер отменённого раунда убираем, иначе он «оживёт», когда раунд с тем же номером начнут заново.
  const { roundTimer, ...rest } = t;
  const keep = roundTimer && roundTimer.round < t.rounds.length ? { roundTimer } : {};
  return { ...rest, ...keep, rounds: t.rounds.slice(0, -1), finished: false };
}

export const setFinished = (t: Tournament, finished: boolean): Tournament => ({ ...t, finished });

/**
 * Поздняя регистрация: игрок входит в турнир с нулём очков и играет со следующего раунда.
 * Если он был в дропе — просто возвращается. До старта драфта получает место за столом.
 */
export function addPlayer(t: Tournament, player: { id: string; name: string }): Tournament {
  if (t.finished || t.playoff) return t;
  const existing = t.players.find((p) => p.id === player.id);
  if (existing) return existing.dropped ? toggleDrop(t, player.id) : t;
  return {
    ...t,
    players: [...t.players, { id: player.id, name: player.name, dropped: false }],
    seating: [...t.seating, player.id],
  };
}

/** Можно ли менять игроков за этим столом: результат ещё не введён (стол бая — всегда). */
const swappable = (tb: Table) => tb.playerIds.length === 1 || tb.result === null;

/**
 * Ручная правка пар: меняет местами двух игроков последнего раунда.
 * Работает, только пока за их столами нет результата. Внутри одного стола Commander
 * меняет порядок хода. У стола бая результат остаётся «бай» — уже для нового игрока.
 */
export function swapPlayers(t: Tournament, a: string, b: string): Tournament {
  const round = t.rounds.at(-1);
  if (!round || t.finished || t.playoff || a === b) return t;
  const ta = round.tables.find((tb) => tb.playerIds.includes(a));
  const tb = round.tables.find((x) => x.playerIds.includes(b));
  if (!ta || !tb || !swappable(ta) || !swappable(tb)) return t;
  const swap = (id: string) => (id === a ? b : id === b ? a : id);
  const tables = round.tables.map((x) => (x === ta || x === tb ? { ...x, playerIds: x.playerIds.map(swap) } : x));
  return { ...t, rounds: [...t.rounds.slice(0, -1), { ...round, tables }] };
}

/** Пары и столы, которые в этом раунде повторяют встречу из прошлых раундов. */
export function repeatTables(t: Tournament, roundNumber: number): Set<number> {
  const before = playedPairs({ ...t, rounds: t.rounds.filter((r) => r.number < roundNumber) });
  const round = t.rounds.find((r) => r.number === roundNumber);
  const out = new Set<number>();
  for (const tb of round?.tables ?? [])
    for (let i = 0; i < tb.playerIds.length; i++)
      for (let j = i + 1; j < tb.playerIds.length; j++)
        if (before.has(pairKey(tb.playerIds[i], tb.playerIds[j]))) out.add(tb.number);
  return out;
}

/** Результаты ещё не вводились (баи не в счёт) — настройки турнира можно менять. */
export const noResultsYet = (t: Tournament) =>
  t.rounds.every((r) => r.tables.every((tb) => tb.playerIds.length === 1 || tb.result === null));

/** Число раундов: меняется до первого результата, 1–12. */
export function setTotalRounds(t: Tournament, n: number): Tournament {
  if (t.finished || !noResultsYet(t)) return t;
  return { ...t, totalRounds: Math.min(12, Math.max(1, Math.round(n))) };
}

/** Плей-офф, выбранный заранее: меняется до первого результата. 0 — без плей-оффа. */
export function setPlayoffSize(t: Tournament, size: number): Tournament {
  if (t.finished || t.playoff || !noResultsYet(t)) return t;
  const { playoffSize: _, ...rest } = t;
  return size > 0 ? { ...rest, playoffSize: size } : rest;
}
