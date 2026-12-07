import { useState, type FormEvent } from 'react';
import { playoffOptions } from '../engine/playoff';
import { createTournament, recommendedRounds } from '../engine/tournament';
import { DEFAULT_SCORING, MIN_PLAYERS, type Format } from '../engine/types';
import { addTournament, ensureRosterPlayer, useAppState } from '../store';
import { Avatar, FORMAT_LABEL, PlayoffPicker, Segmented, Stepper, TopBar } from '../ui';

const MAX_NAME = 24;
const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export function NewTournament() {
  const { roster } = useAppState();
  const [format, setFormat] = useState<Format>('draft');
  const [title, setTitle] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [rounds, setRounds] = useState<number | null>(null);
  const [scoring, setScoring] = useState(DEFAULT_SCORING.commander);
  const [playoffPick, setPlayoff] = useState(0);

  const date = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  const defaultTitle = `${FORMAT_LABEL[format]} · ${date}`;
  const recommended = names.length >= MIN_PLAYERS[format] ? recommendedRounds(format, names.length) : 3;
  const totalRounds = rounds ?? recommended;
  const missing = MIN_PLAYERS[format] - names.length;
  const playoffChoices = playoffOptions(format, names.length);
  const playoff = playoffChoices.includes(playoffPick) ? playoffPick : 0;
  const suggestions = roster.filter((p) => !names.some((n) => same(n, p.name)));

  const add = (raw: string) => {
    const name = raw.trim().slice(0, MAX_NAME);
    if (!name || names.some((n) => same(n, name))) return;
    setNames([...names, name]);
  };

  const submitName = (e: FormEvent) => {
    e.preventDefault();
    add(input);
    setInput('');
  };

  const create = () => {
    const players = names.map((n) => ensureRosterPlayer(n));
    const t = createTournament({
      name: title.trim() || defaultTitle,
      format,
      players,
      totalRounds,
      scoring: format === 'commander' ? scoring : undefined,
      playoffSize: playoff,
    });
    addTournament(t);
    location.hash = `#/t/${t.id}`;
  };

  return (
    <div className="page with-cta">
      <TopBar title="Новый турнир" />

      <section className="field">
        <label>Формат</label>
        <Segmented
          value={format}
          onChange={setFormat}
          options={[
            { value: 'draft', label: 'Драфт / Limited' },
            { value: 'commander', label: 'Commander' },
          ]}
        />
        <p className="hint">
          {format === 'draft'
            ? 'Матчи 1 на 1. Раунд 1 — с сидящим напротив, дальше швейцарская система.'
            : 'Столы по 4 игрока (или по 3, если не делится). Побеждает один игрок за столом.'}
        </p>
      </section>

      <section className="field">
        <label htmlFor="title">Название</label>
        <input
          id="title"
          className="input"
          value={title}
          maxLength={40}
          placeholder={defaultTitle}
          onChange={(e) => setTitle(e.target.value)}
        />
      </section>

      <section className="field">
        <label htmlFor="player">Игроки · {names.length}</label>
        <form className="add-row" onSubmit={submitName}>
          <input
            id="player"
            className="input"
            value={input}
            maxLength={MAX_NAME}
            placeholder="Имя игрока"
            autoComplete="off"
            enterKeyHint="done"
            onChange={(e) => setInput(e.target.value)}
          />
          <button className="btn primary" type="submit" disabled={!input.trim()}>
            Добавить
          </button>
        </form>

        {suggestions.length > 0 && (
          <div className="chips">
            {suggestions.map((p) => (
              <button key={p.id} type="button" className="chip" onClick={() => add(p.name)}>
                + {p.name}
              </button>
            ))}
          </div>
        )}

        <ul className="player-list">
          {names.map((n, i) => (
            <li key={n}>
              <Avatar index={i} name={n} />
              <span className="grow">{n}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Убрать игрока ${n}`}
                onClick={() => setNames(names.filter((x) => x !== n))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="field row">
        <div className="grow">
          <label>Раундов</label>
          <p className="hint">
            {names.length >= MIN_PLAYERS[format]
              ? `Для такого числа игроков обычно играют ${recommended}.`
              : `Рекомендуем ${recommended}.`}
          </p>
        </div>
        <Stepper label="Раундов" value={totalRounds} min={1} max={12} onChange={setRounds} />
      </section>

      <section className="field">
        <label>Плей-офф</label>
        <PlayoffPicker format={format} options={playoffChoices} value={playoff} onChange={setPlayoff} />
        <p className="hint">
          {playoff === 0
            ? 'Победитель — лучший по таблице после всех раундов.'
            : format === 'draft'
              ? `После раундов лучшие ${playoff} играют на выбывание: первый с последним из топа. Победитель финала — чемпион.`
              : `После раундов лучшие ${playoff} садятся за финальный стол, его победитель — чемпион.`}
          {playoffChoices.length < (format === 'draft' ? 3 : 2) && ' Больше вариантов появится, когда добавите игроков.'}
        </p>
      </section>

      {format === 'commander' && (
        <section className="field">
          <label>Очки за стол</label>
          <div className="scoring">
            {(
              [
                ['win', 'Победа'],
                ['draw', 'Ничья'],
                ['loss', 'Поражение'],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <span className="hint">{label}</span>
                <Stepper label={label} value={scoring[key]} min={0} max={10} onChange={(v) => setScoring({ ...scoring, [key]: v })} />
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="cta">
        <button className="btn primary big" type="button" disabled={missing > 0} onClick={create}>
          {missing > 0
            ? `Добавьте ещё ${missing}`
            : format === 'draft'
              ? 'Рассадить за стол'
              : 'Создать столы'}
        </button>
      </div>
    </div>
  );
}
