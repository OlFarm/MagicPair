import { useEffect, useRef, useState } from 'react';
import {
  changeLife,
  LIFE_PLAYERS_RANGE,
  LIFE_START_OPTIONS,
  newLifeGame,
  renameLifePlayer,
  resetLife,
  rollDie,
  type LifeGame,
} from '../engine/life';
import { setLifeGame, useLifeGame } from '../store';
import { Avatar, Segmented, Stepper, TopBar, useWakeLock } from '../ui';

/** Случайность для кубиков — криптографическая: чтобы ни у кого не было сомнений в честности броска. */
const fairRng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

const inProgress = (g: LifeGame) => g.players.some((p) => p.life !== g.start);

/** Меняет параметры партии; если счёт уже идёт, сначала спрашивает. */
function restart(g: LifeGame, count: number, start: number) {
  if (inProgress(g) && !confirm('Начать новую партию? Текущий счёт жизней сбросится.')) return;
  setLifeGame(
    newLifeGame(
      count,
      start,
      g.players.map((p) => p.name),
    ),
  );
}

export function Life() {
  const game = useLifeGame();
  const [settings, setSettings] = useState(false);
  useWakeLock(true);

  const two = game.players.length === 2;

  return (
    <div className="page life-page">
      <TopBar title="Жизни и кубик" />

      <div className={`life-grid ${two ? 'two' : ''}`}>
        {game.players.map((p, i) => (
          <LifeTile key={i} index={i} name={p.name} life={p.life} flip={two && i === 0} />
        ))}
      </div>

      <div className="life-bar">
        <button
          type="button"
          className="btn ghost small"
          onClick={() => {
            if (!inProgress(game) || confirm('Сбросить жизни всех игроков?')) setLifeGame(resetLife);
          }}
        >
          Заново
        </button>
        <button
          type="button"
          className={`btn ghost small ${settings ? 'on' : ''}`}
          aria-expanded={settings}
          onClick={() => setSettings(!settings)}
        >
          Настройки
        </button>
      </div>

      {settings && (
        <section className="card life-settings">
          <div className="field row">
            <label>Игроков</label>
            <Stepper
              label="Число игроков"
              value={game.players.length}
              min={LIFE_PLAYERS_RANGE.min}
              max={LIFE_PLAYERS_RANGE.max}
              onChange={(n) => restart(game, n, game.start)}
            />
          </div>
          <div className="field">
            <label>Стартовая жизнь</label>
            <Segmented
              value={String(game.start)}
              options={LIFE_START_OPTIONS.map((v) => ({
                value: String(v),
                label: v === 40 ? '40 · Commander' : String(v),
              }))}
              onChange={(v) => restart(game, game.players.length, Number(v))}
            />
          </div>
          <p className="hint">Чтобы переименовать игрока, нажмите на его имя.</p>
        </section>
      )}

      <Dice names={game.players.map((p) => p.name)} />
    </div>
  );
}

function LifeTile({ index, name, life, flip }: { index: number; name: string; life: number; flip: boolean }) {
  // Последнее изменение («−3») показываем, пока по плитке тапают, и прячем через пару секунд.
  const [delta, setDelta] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const add = (d: number) => {
    setLifeGame((g) => changeLife(g, index, d));
    setDelta((x) => x + d);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDelta(0), 1800);
  };

  const rename = () => {
    const next = prompt('Имя игрока', name)?.trim().slice(0, 24);
    if (next) setLifeGame((g) => renameLifePlayer(g, index, next));
  };

  return (
    <div className={`life-tile ${flip ? 'flip' : ''} ${life <= 0 ? 'dead' : ''}`}>
      <button type="button" className="life-name" onClick={rename}>
        <Avatar index={index} name={name} size={24} />
        <span className="ellipsis">{name}</span>
      </button>
      <div className="life-main">
        <button type="button" className="life-tap minus" aria-label={`${name}: минус 1`} onClick={() => add(-1)}>
          −
        </button>
        <div className="life-value" aria-live="polite">
          {life}
          {delta !== 0 && <span className={`life-delta ${delta > 0 ? 'up' : 'down'}`}>{delta > 0 ? `+${delta}` : delta}</span>}
        </div>
        <button type="button" className="life-tap plus" aria-label={`${name}: плюс 1`} onClick={() => add(1)}>
          +
        </button>
      </div>
      <div className="life-steps">
        <button type="button" onClick={() => add(-5)}>
          −5
        </button>
        <button type="button" onClick={() => add(5)}>
          +5
        </button>
      </div>
    </div>
  );
}

type Roll = { id: number; title: string; value: string };

function Dice({ names }: { names: string[] }) {
  const [roll, setRoll] = useState<Roll | null>(null);
  const show = (title: string, value: string) => setRoll((r) => ({ id: (r?.id ?? 0) + 1, title, value }));

  return (
    <section className="dice">
      <h2>Кубик</h2>
      <div className="dice-actions">
        <button type="button" className="btn ghost" onClick={() => show('Монетка', rollDie(2, fairRng) === 1 ? 'Орёл' : 'Решка')}>
          Монетка
        </button>
        <button type="button" className="btn ghost" onClick={() => show('Кубик d6', String(rollDie(6, fairRng)))}>
          d6
        </button>
        <button type="button" className="btn ghost" onClick={() => show('Кубик d20', String(rollDie(20, fairRng)))}>
          d20
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => show('Первым ходит', names[rollDie(names.length, fairRng) - 1])}
        >
          Кто первый
        </button>
      </div>
      {roll && (
        <div key={roll.id} className="card dice-result" role="status">
          <span className="muted">{roll.title}</span>
          <strong>{roll.value}</strong>
        </div>
      )}
    </section>
  );
}
