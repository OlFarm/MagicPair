import { useRef, useState } from 'react';
import { backupFileName, parseBackup, serializeBackup } from '../backup';
import { finalStandings } from '../engine/playoff';
import type { Tournament } from '../engine/types';
import {
  deleteTournament,
  dismissBrokenData,
  getAppState,
  getBrokenData,
  replaceAppState,
  useAppState,
  useStorageStatus,
} from '../store';
import { downloadFile, FORMAT_LABEL, playersLabel, plural } from '../ui';

function status(t: Tournament): string {
  if (t.finished) return `Победитель: ${finalStandings(t)[0]?.name ?? '—'}`;
  if (t.playoff) return 'Плей-офф';
  if (t.rounds.length === 0) return 'Рассадка';
  return `Раунд ${t.rounds.length} из ${t.totalRounds}`;
}

const tournamentsLabel = (n: number) => `${n} ${plural(n, ['турнир', 'турнира', 'турниров'])}`;

function StorageNotice() {
  const storage = useStorageStatus();

  if (storage === 'unavailable') {
    return (
      <div className="notice warn" role="alert">
        <strong>Данные не сохраняются</strong>
        <p>
          Браузер не даёт сайту хранить данные (например, в приватном окне). Турниры пропадут, когда вы закроете
          вкладку. Откройте сайт в обычном окне или сохраните копию в файл.
        </p>
      </div>
    );
  }

  if (storage === 'recovered') {
    return (
      <div className="notice warn" role="alert">
        <strong>Сохранённые турниры не прочитались</strong>
        <p>
          Данные на устройстве повреждены. Мы их не удалили: сохраните их файлом и пришлите разработчику, чтобы
          попробовать восстановить. Если у вас есть копия, загрузите её ниже.
        </p>
        <div className="notice-actions">
          <button
            type="button"
            className="btn small primary"
            onClick={() => {
              const raw = getBrokenData();
              if (raw !== null) downloadFile(`magicpair-повреждённые-${backupFileName().slice("magicpair-".length)}`, raw);
            }}
          >
            Сохранить файлом
          </button>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => {
              if (confirm('Удалить повреждённые данные с устройства? Восстановить их будет нельзя.')) dismissBrokenData();
            }}
          >
            Удалить
          </button>
        </div>
      </div>
    );
  }

  return null;
}

function Backup() {
  const { tournaments } = useAppState();
  const fileInput = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const onFile = async (file: File) => {
    const parsed = parseBackup(await file.text());
    if (!parsed.ok) {
      setMessage({ ok: false, text: parsed.error });
      return;
    }
    const current = getAppState().tournaments.length;
    const incoming = parsed.state.tournaments.length;
    const question =
      current === 0
        ? `Загрузить копию: ${tournamentsLabel(incoming)}?`
        : `Заменить данные на устройстве (${tournamentsLabel(current)}) копией из файла (${tournamentsLabel(incoming)})? Текущие турниры пропадут.`;
    if (!confirm(question)) return;
    replaceAppState(parsed.state);
    setMessage({ ok: true, text: `Копия загружена: ${tournamentsLabel(incoming)}.` });
  };

  return (
    <section className="backup">
      <h2>Резервная копия</h2>
      <p className="hint">
        Турниры хранятся только в этом браузере. Сохраните копию в файл, чтобы не потерять историю при очистке
        браузера или перенести её на другой телефон.
      </p>
      <div className="backup-actions">
        <button
          type="button"
          className="btn ghost"
          disabled={tournaments.length === 0}
          onClick={() => {
            downloadFile(backupFileName(), serializeBackup(getAppState()));
            setMessage({ ok: true, text: `Копия сохранена: ${tournamentsLabel(tournaments.length)}.` });
          }}
        >
          Сохранить в файл
        </button>
        <button type="button" className="btn ghost" onClick={() => fileInput.current?.click()}>
          Загрузить из файла
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void onFile(file);
        }}
      />
      {message && (
        <p className={`backup-msg ${message.ok ? 'ok' : 'err'}`} role="status">
          {message.text}
        </p>
      )}
    </section>
  );
}

export function Home() {
  const { tournaments } = useAppState();

  return (
    <div className="page">
      <header className="hero">
        <img src="./icon.svg" alt="" width={72} height={72} />
        <h1>MagicPair</h1>
        <p>Рассадка, паринги и таблица для драфта и Commander</p>
      </header>

      <StorageNotice />

      <a className="btn primary big" href="#/new">
        Новый турнир
      </a>
      <a className="btn ghost big" href="#/stats">
        Статистика игроков
      </a>
      <a className="btn ghost big" href="#/life">
        Счётчик жизней и кубик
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

      <Backup />
    </div>
  );
}
