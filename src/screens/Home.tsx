import { useRef, useState } from 'react';
import { backupFileName, parseBackup } from '../backup';
import { finalStandings } from '../engine/playoff';
import type { Tournament } from '../engine/types';
import { LANGS, tr } from '../i18n';
import {
  deleteTournament,
  dismissBrokenData,
  getAppState,
  getBrokenData,
  replaceAppState,
  saveBackupFile,
  chooseLang,
  setSafetyMode,
  useAppState,
  useLang,
  useSafety,
  useStorageStatus,
} from '../store';
import { daysAgoLabel, downloadFile, FORMAT_LABEL, isInstalled, isIOS, playersLabel, plural, Segmented } from '../ui';

function status(t: Tournament): string {
  if (t.finished) return tr('Победитель: {name}', { name: finalStandings(t)[0]?.name ?? '—' });
  if (t.playoff) return tr('Плей-офф');
  if (t.rounds.length === 0) return tr('Рассадка');
  return tr('Раунд {n} из {m}', { n: t.rounds.length, m: t.totalRounds });
}

const tournamentsLabel = (n: number) => `${n} ${plural(n, ['турнир', 'турнира', 'турниров'])}`;

function StorageNotice() {
  const storage = useStorageStatus();

  if (storage === 'unavailable') {
    return (
      <div className="notice warn" role="alert">
        <strong>{tr('Данные не сохраняются')}</strong>
        <p>
          {tr(
            'Браузер не даёт сайту хранить данные (например, в приватном окне). Турниры пропадут, когда вы закроете вкладку. Откройте сайт в обычном окне или сохраните копию в файл.',
          )}
        </p>
      </div>
    );
  }

  if (storage === 'recovered') {
    return (
      <div className="notice warn" role="alert">
        <strong>{tr('Сохранённые турниры не прочитались')}</strong>
        <p>
          {tr(
            'Данные на устройстве повреждены. Мы их не удалили: сохраните их файлом и пришлите разработчику, чтобы попробовать восстановить. Если у вас есть копия, загрузите её ниже.',
          )}
        </p>
        <div className="notice-actions">
          <button
            type="button"
            className="btn small primary"
            onClick={() => {
              const raw = getBrokenData();
              if (raw !== null) downloadFile(`magicpair-${tr('повреждённые')}-${backupFileName().slice("magicpair-".length)}`, raw);
            }}
          >
            {tr('Сохранить файлом')}
          </button>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => {
              if (confirm(tr('Удалить повреждённые данные с устройства? Восстановить их будет нельзя.'))) dismissBrokenData();
            }}
          >
            {tr('Удалить')}
          </button>
        </div>
      </div>
    );
  }

  return null;
}

/** Вопрос при первом запуске: хранить историю или пользоваться разово. */
function SafetyAsk() {
  const { mode } = useSafety();
  const storage = useStorageStatus();
  if (mode !== null || storage === 'unavailable') return null;
  return (
    <div className="notice ask" role="region" aria-label={tr('Хранение данных')}>
      <strong>{tr('Хранить историю турниров на этом устройстве?')}</strong>
      <p>
        {tr(
          'Турниры сохраняются только в браузере. Браузер может удалить их сам, например при нехватке места или (на iPhone) если сайт неделю не открывали.',
        )}
      </p>
      <div className="notice-actions">
        <button type="button" className="btn small primary" onClick={() => setSafetyMode('keep')}>
          {tr('Да, храните историю')}
        </button>
        <button type="button" className="btn small ghost" onClick={() => setSafetyMode('once')}>
          {tr('Только на один раз')}
        </button>
      </div>
      <p className="hint">
        {tr('«Храните» — попросим браузер не удалять данные и после каждого турнира предложим сохранить копию в файл.')}
      </p>
    </div>
  );
}

/** Индикатор: защищены ли данные и когда была последняя копия. */
function SafetyStatus() {
  const { mode, persist, lastBackup } = useSafety();
  const installed = isInstalled();
  const ios = isIOS();
  const safe = persist === 'granted';

  let installHint: string | null = null;
  if (!installed) {
    installHint = ios
      ? tr(
          'Установите MagicPair: в Safari нажмите «Поделиться» → «На экран Домой» и открывайте приложение оттуда. Без этого iPhone удаляет данные сайта, который не открывали 7 дней.',
        )
      : tr(
          'Установите MagicPair на главный экран (меню браузера → «Установить приложение» или «Добавить на главный экран»): установленному приложению браузер охотнее обещает не удалять данные.',
        );
  }

  return (
    <div className={`safety ${safe ? 'ok' : 'warn'}`}>
      <p className="safety-line">
        <span className="safety-dot" aria-hidden="true" />
        {safe ? (
          <span>{tr('Защищено: браузер обещал не удалять данные сам.')}</span>
        ) : (
          <span>
            {tr('Не защищено: браузер может удалить данные сам.')}
            {persist === 'unsupported' && ' ' + tr('Этот браузер не умеет защищать данные.')}
            {persist === 'denied' && mode === 'keep' && ' ' + tr('Браузер пока отказал в защите.')}
          </span>
        )}
      </p>
      <p className="hint">
        {lastBackup
          ? tr('Последняя копия в файл: {when}.', { when: daysAgoLabel(lastBackup) })
          : tr('Копию в файл ещё не сохраняли.')}
        {!safe && ' ' + tr('Копия в файле — единственное, что точно переживёт очистку браузера.')}
      </p>
      {!safe && installHint && <p className="hint">{installHint}</p>}
      <div className="safety-mode">
        <span className="muted">{tr('Режим:')}</span>
        <button
          type="button"
          className={`btn small ghost ${mode === 'keep' ? 'on' : ''}`}
          aria-pressed={mode === 'keep'}
          onClick={() => setSafetyMode('keep')}
        >
          {tr('Храню историю')}
        </button>
        <button
          type="button"
          className={`btn small ghost ${mode === 'once' ? 'on' : ''}`}
          aria-pressed={mode === 'once'}
          onClick={() => setSafetyMode('once')}
        >
          {tr('Только на один раз')}
        </button>
      </div>
    </div>
  );
}

/** Язык интерфейса. Подписи даны на обоих языках, чтобы переключатель находился без перевода. */
function LanguagePicker() {
  const lang = useLang();
  return (
    <section className="lang-pick">
      <h2>Язык · Language</h2>
      <Segmented value={lang} options={LANGS} onChange={chooseLang} />
    </section>
  );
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
        ? tr('Загрузить копию: {n}?', { n: tournamentsLabel(incoming) })
        : tr('Заменить данные на устройстве ({current}) копией из файла ({incoming})? Текущие турниры пропадут.', {
            current: tournamentsLabel(current),
            incoming: tournamentsLabel(incoming),
          });
    if (!confirm(question)) return;
    replaceAppState(parsed.state);
    setMessage({ ok: true, text: tr('Копия загружена: {n}.', { n: tournamentsLabel(incoming) }) });
  };

  return (
    <section className="backup">
      <h2>{tr('Сохранность данных')}</h2>
      <SafetyStatus />
      <p className="hint">{tr('Файл с копией можно загрузить обратно после очистки браузера или на другом устройстве.')}</p>
      <div className="backup-actions">
        <button
          type="button"
          className="btn ghost"
          disabled={tournaments.length === 0}
          onClick={() => {
            saveBackupFile(downloadFile);
            setMessage({ ok: true, text: tr('Копия сохранена: {n}.', { n: tournamentsLabel(tournaments.length) }) });
          }}
        >
          {tr('Сохранить в файл')}
        </button>
        <button type="button" className="btn ghost" onClick={() => fileInput.current?.click()}>
          {tr('Загрузить из файла')}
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
        <p>{tr('Рассадка, паринги и таблица для драфта и Commander')}</p>
      </header>

      <StorageNotice />
      <SafetyAsk />

      <a className="btn primary big" href="#/new">
        {tr('Новый турнир')}
      </a>
      <div className="home-duo">
        <a className="btn ghost" href="#/life">
          {tr('Счётчик жизней')}
          <small>{tr('и кубик')}</small>
        </a>
        <a className="btn ghost" href="#/stats">
          {tr('Статистика')}
          <small>{tr('игроков')}</small>
        </a>
      </div>

      <h2>{tr('Турниры')}</h2>
      {tournaments.length === 0 && (
        <p className="empty">
          {tr('Здесь появятся ваши турниры. Они хранятся на этом устройстве и работают без интернета.')}
        </p>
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
              aria-label={tr('Удалить турнир {name}', { name: t.name })}
              onClick={() => {
                if (confirm(tr('Удалить турнир «{name}»? Его результаты пропадут из статистики.', { name: t.name })))
                  deleteTournament(t.id);
              }}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>

      <Backup />
      <LanguagePicker />
    </div>
  );
}
