import { describe, expect, it } from 'vitest';
import {
  advancePlayoff,
  canAdvancePlayoff,
  finalStandings,
  playoffChampion,
  plannedPlayoff,
  playoffSizes,
  setPlayoffResult,
  startPlayoff,
  undoPlayoffRound,
} from './playoff';
import { computeStandings } from './standings';
import { addPlayer, createTournament, setPlayoffSize, setTotalRounds, repeatTables, setResult, startNextRound, swapPlayers, toggleDrop } from './tournament';
import type { Tournament } from './types';
import { seededRng } from './util';

const names = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));

function playSwiss(t: Tournament, rng: () => number): Tournament {
  while (t.rounds.length < t.totalRounds || t.rounds.at(-1)!.tables.some((tb) => !tb.result)) {
    if (t.rounds.length === 0 || t.rounds.at(-1)!.tables.every((tb) => tb.result)) t = startNextRound(t, rng);
    const r = t.rounds.at(-1)!;
    for (const tb of r.tables) {
      if (tb.result) continue;
      t =
        t.format === 'draft'
          ? setResult(t, r.number, tb.number, { kind: 'duel', wins: rng() < 0.5 ? [2, 1] : [0, 2] })
          : setResult(t, r.number, tb.number, { kind: 'pod', winnerId: tb.playerIds[0] });
    }
  }
  return t;
}

/** Доигрывает текущий раунд плей-оффа: побеждает первый за столом. */
function playPlayoffRound(t: Tournament): Tournament {
  const r = t.playoff!.rounds.at(-1)!;
  for (const tb of r.tables)
    t = setPlayoffResult(
      t,
      r.number,
      tb.number,
      t.format === 'draft' ? { kind: 'duel', wins: [2, 0] } : { kind: 'pod', winnerId: tb.playerIds[0] },
    );
  return t;
}

describe('плей-офф', () => {
  it('топ-8 драфта: сетка 1–8, 4–5, 2–7, 3–6, три раунда, у чемпиона первое место', () => {
    const rng = seededRng(21);
    let t = playSwiss(createTournament({ name: 't', format: 'draft', players: names(10), totalRounds: 3 }, rng), rng);
    expect(playoffSizes(t)).toEqual([2, 4, 8]);
    const rank = new Map(computeStandings(t).map((s) => [s.playerId, s.rank]));
    t = startPlayoff(t, 8, rng);
    // Посев идёт по местам швейцарки (равных на границе рассудит жребий).
    const swiss = t.playoff!.seeds;
    const ranks = swiss.map((id) => rank.get(id)!);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(t.playoff!.rounds[0].tables.map((tb) => tb.playerIds)).toEqual(
      [
        [1, 8],
        [4, 5],
        [2, 7],
        [3, 6],
      ].map(([a, b]) => [swiss[a - 1], swiss[b - 1]]),
    );
    expect(playoffSizes(t)).toEqual([]);

    // Ничья в плей-оффе не продвигает сетку.
    t = setPlayoffResult(t, 1, 1, { kind: 'duel', wins: [1, 1] });
    expect(canAdvancePlayoff(t)).toBe(false);

    t = playPlayoffRound(t);
    t = advancePlayoff(t);
    expect(t.playoff!.rounds[1].tables.map((tb) => tb.playerIds)).toEqual([
      [swiss[0], swiss[3]],
      [swiss[1], swiss[2]],
    ]);
    t = advancePlayoff(playPlayoffRound(t));
    expect(t.playoff!.rounds[2].tables).toHaveLength(1);
    t = playPlayoffRound(t);
    expect(canAdvancePlayoff(t)).toBe(false);
    expect(playoffChampion(t)).toBe(swiss[0]);

    const final = finalStandings(t);
    expect(final.map((s) => s.playerId).slice(0, 4)).toEqual([swiss[0], swiss[1], swiss[2], swiss[3]]);
    expect(final.map((s) => s.rank).slice(0, 8)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(final).toHaveLength(10);

    t = undoPlayoffRound(undoPlayoffRound(undoPlayoffRound(t)));
    expect(t.playoff).toBeUndefined();
  });

  it('дропнутые игроки в плей-офф не попадают', () => {
    const rng = seededRng(5);
    let t = playSwiss(createTournament({ name: 't', format: 'draft', players: names(6), totalRounds: 3 }, rng), rng);
    const leader = computeStandings(t)[0].playerId;
    t = startPlayoff(toggleDrop(t, leader), 4);
    expect(t.playoff!.seeds).not.toContain(leader);
  });

  it('Commander: финальный стол топ-4, победитель стола — чемпион', () => {
    const rng = seededRng(8);
    let t = playSwiss(createTournament({ name: 't', format: 'commander', players: names(8), totalRounds: 2 }, rng), rng);
    expect(playoffSizes(t)).toEqual([3, 4]);
    t = startPlayoff(t, 4);
    expect(t.playoff!.rounds[0].tables).toHaveLength(1);
    const pod = t.playoff!.rounds[0].tables[0].playerIds;
    t = setPlayoffResult(t, 1, 1, { kind: 'pod', winnerId: pod[3] });
    expect(canAdvancePlayoff(t)).toBe(false);
    expect(finalStandings(t)[0].playerId).toBe(pod[3]);
  });
});

describe('правки турнира', () => {
  it('поздняя регистрация: новый игрок играет со следующего раунда', () => {
    const rng = seededRng(2);
    let t = createTournament({ name: 't', format: 'draft', players: names(4), totalRounds: 3 }, rng);
    t = playSwiss({ ...t, totalRounds: 1 }, rng);
    t = addPlayer({ ...t, totalRounds: 3 }, { id: 'late', name: 'Late' });
    expect(computeStandings(t).find((s) => s.playerId === 'late')!.points).toBe(0);
    t = startNextRound(t, rng);
    expect(t.rounds[1].tables.flatMap((tb) => tb.playerIds)).toContain('late');
    // Повторное добавление того же игрока ничего не меняет.
    expect(addPlayer(t, { id: 'late', name: 'Late' })).toBe(t);
  });

  it('ручная правка пар: обмен только за столами без результата', () => {
    const rng = seededRng(3);
    let t = createTournament({ name: 't', format: 'draft', players: names(5), totalRounds: 3 }, rng);
    t = startNextRound(t, rng);
    const [t1, t2, bye] = t.rounds[0].tables;
    expect(bye.playerIds).toHaveLength(1);
    const a = t1.playerIds[0];
    const b = t2.playerIds[1];
    const c = bye.playerIds[0];
    t = swapPlayers(t, a, b);
    expect(t.rounds[0].tables[0].playerIds).toContain(b);
    expect(t.rounds[0].tables[1].playerIds).toContain(a);
    // Игрок с бая садится за стол, его соперник уходит на бай.
    t = swapPlayers(t, a, c);
    expect(t.rounds[0].tables[2]).toMatchObject({ playerIds: [a], result: { kind: 'bye' } });
    expect(new Set(t.rounds[0].tables.flatMap((tb) => tb.playerIds)).size).toBe(5);
    // Результат введён — стол больше не меняется.
    t = setResult(t, 1, 1, { kind: 'duel', wins: [2, 0] });
    const locked = t.rounds[0].tables[0].playerIds[0];
    expect(swapPlayers(t, locked, c)).toBe(t);
  });

  it('помечает столы с повторной встречей', () => {
    const rng = seededRng(4);
    let t = playSwiss(createTournament({ name: 't', format: 'draft', players: names(4), totalRounds: 1 }, rng), rng);
    t = startNextRound({ ...t, totalRounds: 2 }, rng);
    expect(repeatTables(t, 2).size).toBe(0);
    const [x, y] = t.rounds[0].tables[0].playerIds;
    const other = t.rounds[1].tables.find((tb) => tb.playerIds.includes(x))!.playerIds.find((id) => id !== x)!;
    t = swapPlayers(t, other, y);
    expect(repeatTables(t, 2).size).toBeGreaterThan(0);
  });

  it('ничейная игра даёт 1 игровое очко из 3 (счёт 1-1-1)', () => {
    const rng = seededRng(6);
    let t = createTournament({ name: 't', format: 'draft', players: names(2), totalRounds: 1 }, rng);
    t = startNextRound(t, rng);
    t = setResult(t, 1, 1, { kind: 'duel', wins: [1, 1], draws: 1 });
    const s = computeStandings(t);
    expect(s[0].draws).toBe(1);
    expect(s[0].gw).toBeCloseTo(4 / 9);
    expect(s[0].rank).toBe(1);
    expect(s[1].rank).toBe(1);
  });
});

describe('настройки до старта', () => {
  it('плей-офф задаётся при создании и стартует по плану; при нехватке игроков — меньший топ', () => {
    const rng = seededRng(12);
    let t = createTournament({ name: 't', format: 'draft', players: names(8), totalRounds: 2, playoffSize: 8 }, rng);
    expect(plannedPlayoff(t)).toBeNull(); // швейцарка ещё не сыграна
    t = playSwiss(t, rng);
    expect(plannedPlayoff(t)).toBe(8);
    t = toggleDrop(t, 'p1');
    expect(plannedPlayoff(t)).toBe(4);
  });

  it('раунды и плей-офф меняются только до первого результата', () => {
    const rng = seededRng(13);
    let t = createTournament({ name: 't', format: 'commander', players: names(8), totalRounds: 3 }, rng);
    t = setPlayoffSize(setTotalRounds(t, 5), 4);
    expect(t.totalRounds).toBe(5);
    expect(t.playoffSize).toBe(4);
    expect(setTotalRounds(t, 40).totalRounds).toBe(12);
    expect(setPlayoffSize(t, 0).playoffSize).toBeUndefined();
    t = setResult(t, 1, 1, { kind: 'pod', winnerId: t.rounds[0].tables[0].playerIds[0] });
    expect(setTotalRounds(t, 2)).toBe(t);
    expect(setPlayoffSize(t, 3)).toBe(t);
  });
});
