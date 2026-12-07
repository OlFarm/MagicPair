import { computeStandings } from '../engine/standings';
import type { Tournament } from '../engine/types';
import { deleteTournament, useAppState } from '../store';
import { FORMAT_LABEL, playersLabel } from '../ui';

function status(t: Tournament): string {
  if (t.finished) return `Победитель: ${computeStandings(t)[0]?.name ?? '—'}`;
  if (t.rounds.length === 0) return 'Рассадка';
  return `Раунд ${t.rounds.length} из ${t.totalRounds}`;
}

export function Home() {
  const { tournaments } = useAppState();

  return (
    <div className="page">
      <header className="hero">
        <img src="./icon.svg" alt="" width={72} height={72} />
        <h1>PodPair</h1>
        <p>Рассадка, паринги и таблица для драфта и Commander</p>
      </header>

      <a className="btn primary big" href="#/new">
        Новый турнир
      </a>
      <a className="btn ghost big" href="#/stats">
        Статистика игроков
      </a>

      <h2>Турниры</h2>
      {tournaments.length === 0 && (
        <p className="empty">Здесь появятся ваши турниры. Они хранятся на этом устройстве и работают без интернета.</p>
      )}
      <ul className="t-list">
        {tournaments.map((t) => (
          <li key={t.id}>
            <a className={`card t-card ${t.finished ? 'done' : ''}`} href={`#/t/${t.id}`}>
              <span className={`badge ${t.format}`}>{FORMAT_LABEL[t.format]}</span>
              <span className="t-name">{t.name}</span>
              <span className="t-meta">
                {playersLabel(t.players.length)} · {status(t)}
              </span>
            </a>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Удалить турнир ${t.name}`}
              onClick={() => {
                if (confirm(`Удалить турнир «${t.name}»? Его результаты пропадут из статистики.`)) deleteTournament(t.id);
              }}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
