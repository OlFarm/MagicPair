import { tr } from '../i18n';
import { useState } from 'react';
import { computePlayerStats, type PlayerStats } from '../engine/stats';
import type { Format } from '../engine/types';
import { useAppState } from '../store';
import { Avatar, pct, Segmented, TopBar } from '../ui';

/** Минимум сыгранных матчей, чтобы попасть в номинацию «лучший процент побед». */
const MIN_MATCHES = 5;

function best(rows: PlayerStats[], value: (p: PlayerStats) => number): PlayerStats | null {
  const top = [...rows].sort((a, b) => value(b) - value(a))[0];
  return top && value(top) > 0 ? top : null;
}

export function Stats() {
  const { tournaments, roster } = useAppState();
  const [filter, setFilter] = useState<Format | 'all'>('all');
  const rows = computePlayerStats(tournaments, filter);
  const color = (id: string) => Math.max(0, roster.findIndex((p) => p.id === id));

  const mostWins = best(rows, (p) => p.wins);
  const mostTitles = best(rows, (p) => p.titles);
  const bestRate = best(
    rows.filter((p) => p.wins + p.losses + p.draws >= MIN_MATCHES),
    (p) => p.winRate,
  );
  const highlights = [
    mostTitles && { label: tr('Больше всех титулов'), player: mostTitles, value: String(mostTitles.titles) },
    mostWins && { label: tr('Больше всех побед'), player: mostWins, value: String(mostWins.wins) },
    bestRate && { label: tr('Лучший процент побед (от {n} матчей)', { n: MIN_MATCHES }), player: bestRate, value: pct(bestRate.winRate) },
  ].filter((h) => !!h);

  return (
    <div className="page">
      <TopBar title={tr('Статистика')} sub={tr('По всем турнирам на этом устройстве')} />
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: tr('Все') },
          { value: 'draft', label: tr('Драфт') },
          { value: 'commander', label: 'Commander' },
        ]}
      />

      {rows.length === 0 ? (
        <p className="empty">{tr('Пока нет данных. Статистика появится после первого турнира.')}</p>
      ) : (
        <>
          <div className="highlights">
            {highlights.map((h) => (
              <div className="card highlight" key={h.label}>
                <span className="hint">{h.label}</span>
                <div className="highlight-row">
                  <Avatar index={color(h.player.playerId)} name={h.player.name} />
                  <span className="grow ellipsis">{h.player.name}</span>
                  <strong>{h.value}</strong>
                </div>
              </div>
            ))}
          </div>

          <div className="table-wrap">
            <table className="standings">
              <thead>
                <tr>
                  <th>#</th>
                  <th className="left">{tr('Игрок')}</th>
                  <th title={tr('Первые места')}>{tr('Титулы')}</th>
                  <th title={tr('Места 1–3')}>{tr('Топ-3')}</th>
                  <th title={tr('Победы, поражения, ничьи')}>{tr('В-П-Н')}</th>
                  <th>{tr('Побед')}</th>
                  <th>{tr('Турниры')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p, i) => (
                  <tr key={p.playerId}>
                    <td className="muted">{i + 1}</td>
                    <td className="left">
                      <span className="name-cell">
                        <Avatar index={color(p.playerId)} name={p.name} size={28} />
                        <span className="ellipsis">{p.name}</span>
                      </span>
                    </td>
                    <td className={p.titles ? 'gold' : 'muted'}>{p.titles}</td>
                    <td>{p.podiums}</td>
                    <td>
                      {p.wins}-{p.losses}-{p.draws}
                    </td>
                    <td>{pct(p.winRate)}</td>
                    <td>{p.tournaments}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            {tr(
              'Титулы и топ-3 считаются только по завершённым турнирам. Победы — это выигранные матчи (драфт) или столы (Commander), баи не учитываются.',
            )}
          </p>
        </>
      )}
    </div>
  );
}
