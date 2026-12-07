import { describe, expect, it } from 'vitest';
import { commanderPods, draftFirstRound, podSizes, swissPairs } from './pairing';
import { computeStandings } from './standings';
import { computePlayerStats } from './stats';
import {
  canStartNextRound,
  missingResults,
  createTournament,
  isRoundComplete,
  setFinished,
  setResult,
  startNextRound,
  toggleDrop,
} from './tournament';
import type { Tournament } from './types';
import { pairKey, seededRng } from './util';

const names = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));

/** Доигрывает текущий раунд случайными результатами. */
function playRound(t: Tournament, rng: () => number): Tournament {
  const round = t.rounds[t.rounds.length - 1];
  for (const tb of round.tables) {
    if (tb.result) continue;
    t =
      t.format === 'draft'
        ? setResult(t, round.number, tb.number, { kind: 'duel', wins: rng() < 0.5 ? [2, 0] : [1, 2] })
        : setResult(t, round.number, tb.number, {
            kind: 'pod',
            winnerId: tb.playerIds[Math.floor(rng() * tb.playerIds.length)],
          });
  }
  return t;
}

function repeatPairs(t: Tournament): number {
  const seen = new Set<string>();
  let repeats = 0;
  for (const r of t.rounds)
    for (const tb of r.tables)
      for (let i = 0; i < tb.playerIds.length; i++)
        for (let j = i + 1; j < tb.playerIds.length; j++) {
          const k = pairKey(tb.playerIds[i], tb.playerIds[j]);
          if (seen.has(k)) repeats++;
          seen.add(k);
        }
  return repeats;
}

describe('драфт', () => {
  it('в раунде 1 парит сидящих напротив', () => {
    expect(draftFirstRound(['1', '2', '3', '4', '5', '6', '7', '8'])).toEqual([
      ['1', '5'],
      ['2', '6'],
      ['3', '7'],
      ['4', '8'],
    ]);
  });

  it('при нечётном числе даёт один бай', () => {
    const groups = draftFirstRound(['1', '2', '3', '4', '5', '6', '7']);
    expect(groups.filter((g) => g.length === 1)).toEqual([['7']]);
    expect(groups.flat().sort()).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('8 игроков, 3 раунда: без повторных встреч, все играют каждый раунд', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = seededRng(seed);
      let t = createTournament({ name: 't', format: 'draft', players: names(8), totalRounds: 3 }, rng);
      for (let r = 0; r < 3; r++) {
        t = startNextRound(t, rng);
        const ids = t.rounds[r].tables.flatMap((tb) => tb.playerIds);
        expect(new Set(ids).size).toBe(8);
        t = playRound(t, rng);
        expect(isRoundComplete(t.rounds[r])).toBe(true);
      }
      expect(repeatPairs(t)).toBe(0);
    }
  });

  it('7 игроков, 3 раунда: никто не получает бай дважды', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rng = seededRng(seed);
      let t = createTournament({ name: 't', format: 'draft', players: names(7), totalRounds: 3 }, rng);
      for (let r = 0; r < 3; r++) t = playRound(startNextRound(t, rng), rng);
      const byes = t.rounds.flatMap((r) => r.tables.filter((tb) => tb.playerIds.length === 1).map((tb) => tb.playerIds[0]));
      expect(byes.length).toBe(3);
      expect(new Set(byes).size).toBe(3);
      expect(repeatPairs(t)).toBe(0);
    }
  });

  it('швейцарка сводит лидеров и допускает повтор, только если иначе нельзя', () => {
    expect(swissPairs(['a', 'b', 'c', 'd'], new Set(), new Set())).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(swissPairs(['a', 'b', 'c', 'd'], new Set([pairKey('a', 'b')]), new Set())).toEqual([
      ['a', 'c'],
      ['b', 'd'],
    ]);
    // Двое игроков, которые уже играли: повтор неизбежен.
    expect(swissPairs(['a', 'b'], new Set([pairKey('a', 'b')]), new Set())).toEqual([['a', 'b']]);
  });

  it('считает очки и тай-брейки', () => {
    const rng = seededRng(7);
    let t = createTournament({ name: 't', format: 'draft', players: names(4), totalRounds: 2 }, rng);
    t = startNextRound(t, rng);
    const [t1, t2] = t.rounds[0].tables;
    t = setResult(t, 1, 1, { kind: 'duel', wins: [2, 0] });
    t = setResult(t, 1, 2, { kind: 'duel', wins: [1, 1] });
    const s = new Map(computeStandings(t).map((x) => [x.playerId, x]));

    const winner = s.get(t1.playerIds[0])!;
    const loser = s.get(t1.playerIds[1])!;
    expect(winner.points).toBe(3);
    expect(winner.gw).toBe(1);
    expect(winner.omw).toBeCloseTo(0.33); // соперник с 0% поднимается до нижней границы
    expect(loser.points).toBe(0);
    expect(loser.omw).toBe(1);
    expect(computeStandings(t)[0].playerId).toBe(winner.playerId);

    const drawn = s.get(t2.playerIds[0])!;
    expect(drawn.points).toBe(1);
    expect(drawn.draws).toBe(1);
    expect(drawn.gw).toBe(0.5);
  });
});

describe('статистика', () => {
  it('собирает победы и титулы одного игрока из нескольких турниров', () => {
    const rng = seededRng(11);
    const played: Tournament[] = [];
    for (let i = 0; i < 2; i++) {
      let t = createTournament({ name: `t${i}`, format: 'draft', players: names(2), totalRounds: 1 }, rng);
      t = startNextRound(t, rng);
      const first = t.rounds[0].tables[0].playerIds[0] === 'p1';
      t = setResult(t, 1, 1, { kind: 'duel', wins: first ? [2, 0] : [0, 2] });
      played.push(setFinished(t, true));
    }
    const stats = computePlayerStats(played);
    expect(stats[0]).toMatchObject({ playerId: 'p1', tournaments: 2, titles: 2, wins: 2, losses: 0, winRate: 1 });
    expect(stats[1]).toMatchObject({ playerId: 'p2', titles: 0, wins: 0, losses: 2 });
    expect(computePlayerStats(played, 'commander')).toEqual([]);
  });

  it('не считает бай победой в матче', () => {
    const rng = seededRng(5);
    let t = createTournament({ name: 't', format: 'draft', players: names(3), totalRounds: 1 }, rng);
    t = startNextRound(t, rng);
    const bye = t.rounds[0].tables.find((tb) => tb.playerIds.length === 1)!.playerIds[0];
    const s = computePlayerStats([t]).find((p) => p.playerId === bye)!;
    expect(s.wins).toBe(0);
  });
});

describe('commander', () => {
  it('режет игроков на столы по 4 и по 3', () => {
    expect(podSizes(3)).toEqual([3]);
    expect(podSizes(4)).toEqual([4]);
    expect(podSizes(5)).toEqual([5]);
    expect(podSizes(6)).toEqual([3, 3]);
    expect(podSizes(7)).toEqual([4, 3]);
    expect(podSizes(8)).toEqual([4, 4]);
    expect(podSizes(9)).toEqual([3, 3, 3]);
    expect(podSizes(10)).toEqual([4, 3, 3]);
    expect(podSizes(11)).toEqual([4, 4, 3]);
    for (let n = 6; n <= 64; n++) {
      const sizes = podSizes(n);
      expect(sizes.reduce((a, b) => a + b, 0)).toBe(n);
      expect(sizes.every((s) => s === 3 || s === 4)).toBe(true);
    }
  });

  it('создаёт столы раунда 1 сразу и начисляет очки победителю', () => {
    const rng = seededRng(3);
    let t = createTournament({ name: 't', format: 'commander', players: names(8), totalRounds: 3 }, rng);
    expect(t.rounds.length).toBe(1);
    expect(t.rounds[0].tables.map((tb) => tb.playerIds.length)).toEqual([4, 4]);
    const pod = t.rounds[0].tables[0];
    t = setResult(t, 1, 1, { kind: 'pod', winnerId: pod.playerIds[2] });
    t = setResult(t, 1, 2, { kind: 'pod', winnerId: null });
    const s = computeStandings(t);
    expect(s[0].playerId).toBe(pod.playerIds[2]);
    expect(s[0].points).toBe(5);
    expect(s.filter((x) => x.points === 1).length).toBe(4);
    expect(s.filter((x) => x.points === 0).length).toBe(3);
  });

  it('16 игроков: во втором раунде нет повторных встреч', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const rng = seededRng(seed);
      let t = createTournament({ name: 't', format: 'commander', players: names(16), totalRounds: 2 }, rng);
      t = startNextRound(playRound(t, rng), rng);
      expect(new Set(t.rounds[1].tables.flatMap((tb) => tb.playerIds)).size).toBe(16);
      expect(repeatPairs(t)).toBe(0);
    }
  });

  it('обмены между столами убирают повторы', () => {
    const ranked = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const played = new Set<string>();
    for (const pod of [ranked.slice(0, 4), ranked.slice(4)])
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) played.add(pairKey(pod[i], pod[j]));
    const pods = commanderPods(ranked, new Map(), played);
    const repeats = pods.reduce((sum, pod) => {
      let n = 0;
      for (let i = 0; i < pod.length; i++)
        for (let j = i + 1; j < pod.length; j++) if (played.has(pairKey(pod[i], pod[j]))) n++;
      return sum + n;
    }, 0);
    // 8 игроков из двух столов по 4: минимум — по два «знакомых» на стол, то есть 2 пары на стол.
    expect(repeats).toBe(4);
  });
});

describe('исправления', () => {
  it('бай уходит другому игроку, если иначе нижнему достаётся повторная встреча', () => {
    // c — нижний, но тогда a и b сыграют второй раз. Бай получает b, пары a–c без повтора.
    expect(swissPairs(['a', 'b', 'c'], new Set([pairKey('a', 'b')]), new Set())).toEqual([['a', 'c'], ['b']]);
    // Второй бай не выдаётся, пока есть кандидаты без бая, даже ценой повтора.
    expect(swissPairs(['a', 'b', 'c'], new Set([pairKey('a', 'b')]), new Set(['a', 'b']))).toEqual([['a', 'b'], ['c']]);
  });

  it('драфт на 5–9 игроков, 3 раунда: ни повторов, ни второго бая на 200 seed', () => {
    for (let n = 5; n <= 9; n++) {
      for (let seed = 1; seed <= 200; seed++) {
        const rng = seededRng(seed * 31 + n);
        let t = createTournament({ name: 't', format: 'draft', players: names(n), totalRounds: 3 }, rng);
        for (let r = 0; r < 3; r++) t = playRound(startNextRound(t, rng), rng);
        const byes = t.rounds.flatMap((r) => r.tables.filter((tb) => tb.playerIds.length === 1).map((tb) => tb.playerIds[0]));
        expect(new Set(byes).size).toBe(byes.length);
        expect(repeatPairs(t)).toBe(0);
      }
    }
  });

  it('не начинает раунд, если активных игроков слишком мало', () => {
    const rng = seededRng(9);
    let d = createTournament({ name: 't', format: 'draft', players: names(4), totalRounds: 3 }, rng);
    d = playRound(startNextRound(d, rng), rng);
    for (const id of ['p1', 'p2', 'p3', 'p4']) d = toggleDrop(d, id);
    expect(canStartNextRound(d)).toBe(false);
    expect(startNextRound(d, rng)).toBe(d);

    let c = createTournament({ name: 't', format: 'commander', players: names(4), totalRounds: 3 }, rng);
    c = playRound(c, rng);
    for (const id of ['p1', 'p2', 'p3']) c = toggleDrop(c, id);
    expect(canStartNextRound(c)).toBe(false);
    expect(startNextRound(c, rng).rounds.length).toBe(1);
  });

  it('полностью равные игроки делят место, а не сортируются по алфавиту', () => {
    const rng = seededRng(4);
    let t = createTournament({ name: 't', format: 'draft', players: names(4), totalRounds: 1 }, rng);
    t = startNextRound(t, rng);
    t = setResult(t, 1, 1, { kind: 'duel', wins: [2, 0] });
    t = setResult(t, 1, 2, { kind: 'duel', wins: [2, 0] });
    expect(computeStandings(t).map((s) => s.rank)).toEqual([1, 1, 3, 3]);
    t = setResult(t, 1, 2, { kind: 'duel', wins: [2, 1] });
    expect(computeStandings(t).map((s) => s.rank)).toEqual([1, 2, 3, 4]);
  });

  it('пустой результат в прошлом раунде не даёт идти дальше', () => {
    const rng = seededRng(11);
    let t = createTournament({ name: 't', format: 'draft', players: names(4), totalRounds: 3 }, rng);
    t = playRound(startNextRound(t, rng), rng);
    t = playRound(startNextRound(t, rng), rng);
    expect(canStartNextRound(t)).toBe(true);
    const holed = setResult(t, 1, 1, null);
    expect(missingResults(holed)).toEqual([{ round: 1, table: 1 }]);
    expect(canStartNextRound(holed)).toBe(false);
  });
});
