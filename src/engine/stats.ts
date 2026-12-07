import { computeStandings } from './standings';
import type { Format, Tournament } from './types';

export interface PlayerStats {
  playerId: string;
  name: string;
  /** Турниры, в которых игрок участвовал (включая незавершённые). */
  tournaments: number;
  /** Первые места в завершённых турнирах. */
  titles: number;
  /** Места 1–3 в завершённых турнирах. */
  podiums: number;
  /** Сыгранные матчи или столы; баи не считаются. */
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
}

/**
 * Статистика считается из истории турниров на лету и нигде не хранится,
 * поэтому исправление результата или удаление турнира сразу в ней отражается.
 */
export function computePlayerStats(tournaments: Tournament[], format: Format | 'all' = 'all'): PlayerStats[] {
  const map = new Map<string, PlayerStats>();
  const sorted = [...tournaments].sort((a, b) => a.createdAt - b.createdAt);

  for (const t of sorted) {
    if (format !== 'all' && t.format !== format) continue;
    for (const s of computeStandings(t)) {
      let p = map.get(s.playerId);
      if (!p) {
        p = { playerId: s.playerId, name: s.name, tournaments: 0, titles: 0, podiums: 0, wins: 0, losses: 0, draws: 0, winRate: 0 };
        map.set(s.playerId, p);
      }
      p.name = s.name;
      p.tournaments++;
      p.wins += s.wins - s.byes;
      p.losses += s.losses;
      p.draws += s.draws;
      if (t.finished) {
        if (s.rank === 1) p.titles++;
        if (s.rank <= 3) p.podiums++;
      }
    }
  }

  const rows = [...map.values()];
  for (const p of rows) {
    const total = p.wins + p.losses + p.draws;
    p.winRate = total ? p.wins / total : 0;
  }
  return rows.sort(
    (a, b) => b.titles - a.titles || b.wins - a.wins || b.winRate - a.winRate || a.name.localeCompare(b.name),
  );
}
