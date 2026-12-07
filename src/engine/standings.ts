import type { Tournament } from './types';

export interface Standing {
  playerId: string;
  name: string;
  dropped: boolean;
  rank: number;
  points: number;
  wins: number;
  losses: number;
  draws: number;
  byes: number;
  /** Средний процент побед соперников. */
  omw: number;
  /** Процент выигранных игр (только для матчей 1 на 1). */
  gw: number;
  /** Средний процент выигранных игр соперников. */
  ogw: number;
}

interface Acc {
  points: number;
  wins: number;
  losses: number;
  draws: number;
  byes: number;
  played: number;
  gamePoints: number;
  games: number;
  opps: string[];
}

/** Проценты считаются равными, если отличаются меньше чем на эту величину (защита от ошибок округления). */
const EPS = 1e-9;

const cmp = (a: number, b: number) => (Math.abs(a - b) < EPS ? 0 : b - a);

/** Порядок мест: очки → OMW → GW → OGW. 0 — игроки полностью равны и делят место. */
export function compareStandings(
  x: Pick<Standing, 'points' | 'omw' | 'gw' | 'ogw'>,
  y: Pick<Standing, 'points' | 'omw' | 'gw' | 'ogw'>,
): number {
  return cmp(x.points, y.points) || cmp(x.omw, y.omw) || cmp(x.gw, y.gw) || cmp(x.ogw, y.ogw);
}

/** Нижняя граница процентов соперника при подсчёте тай-брейков. */
const FLOOR = 0.33;

export function computeStandings(t: Tournament): Standing[] {
  const { win, draw, loss } = t.scoring;
  const acc = new Map<string, Acc>();
  for (const p of t.players)
    acc.set(p.id, { points: 0, wins: 0, losses: 0, draws: 0, byes: 0, played: 0, gamePoints: 0, games: 0, opps: [] });

  for (const round of t.rounds) {
    for (const table of round.tables) {
      const res = table.result;
      if (!res) continue;
      if (res.kind === 'bye') {
        const a = acc.get(table.playerIds[0])!;
        a.points += win;
        a.wins++;
        a.byes++;
        a.played++;
        a.gamePoints += 6;
        a.games += 2;
        continue;
      }
      table.playerIds.forEach((id, i) => {
        const a = acc.get(id)!;
        a.played++;
        a.opps.push(...table.playerIds.filter((o) => o !== id));
        let outcome: 'w' | 'l' | 'd';
        if (res.kind === 'duel') {
          const w = res.wins[i];
          const l = res.wins[1 - i];
          const d = res.draws ?? 0;
          // Ничейная игра даёт 1 игровое очко из 3 — как в правилах турниров MTG.
          a.gamePoints += 3 * w + d;
          a.games += w + l + d;
          outcome = w > l ? 'w' : w < l ? 'l' : 'd';
        } else {
          outcome = res.winnerId === null ? 'd' : res.winnerId === id ? 'w' : 'l';
        }
        if (outcome === 'w') {
          a.wins++;
          a.points += win;
        } else if (outcome === 'l') {
          a.losses++;
          a.points += loss;
        } else {
          a.draws++;
          a.points += draw;
        }
      });
    }
  }

  const mw = (a: Acc) => (a.played && win ? a.points / (win * a.played) : 0);
  const gw = (a: Acc) => (a.games ? a.gamePoints / (3 * a.games) : 0);
  const avg = (ids: string[], f: (a: Acc) => number) =>
    ids.length ? ids.reduce((s, id) => s + Math.max(FLOOR, f(acc.get(id)!)), 0) / ids.length : 0;

  const rows = t.players.map((p) => {
    const a = acc.get(p.id)!;
    return {
      playerId: p.id,
      name: p.name,
      dropped: p.dropped,
      rank: 0,
      points: a.points,
      wins: a.wins,
      losses: a.losses,
      draws: a.draws,
      byes: a.byes,
      omw: avg(a.opps, mw),
      gw: gw(a),
      ogw: avg(a.opps, gw),
    };
  });

  rows.sort((x, y) => compareStandings(x, y) || x.name.localeCompare(y.name));
  // Полное равенство по очкам и всем тай-брейкам — общее место (1, 2, 2, 4), а не «по алфавиту».
  rows.forEach((r, i) => (r.rank = i > 0 && compareStandings(rows[i - 1], r) === 0 ? rows[i - 1].rank : i + 1));
  return rows;
}
