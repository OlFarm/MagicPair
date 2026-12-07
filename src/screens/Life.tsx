import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { tr } from '../i18n';
import {
  addCounter,
  changeCounter,
  changeLife,
  changeStorm,
  changeTax,
  clearDayNight,
  commanderDamage,
  COMMANDER_LETHAL,
  counterLabel,
  COUNTER_LABEL,
  cycleDayNight,
  inProgress,
  LIFE_PLAYERS_RANGE,
  LIFE_START_OPTIONS,
  MAX_NAME,
  newLifeGame,
  playerOut,
  removeCounter,
  renamePlayer,
  resetLife,
  rollDie,
  STANDARD_COUNTERS,
  toggleInitiative,
  toggleMonarch,
  type LifeGame,
  type LifePlayer,
} from '../engine/life';
import {
  setLifeGame,
  LIFE_BGS,
  setLifeSettings,
  undoLife,
  useAppState,
  useCanUndoLife,
  useLifeGame,
  useLifeSettings,
  type LifeBg,
  type LifeSettings,
  type LifeTiles,
  type ScreenMode,
} from '../store';
import { lifeBackHref } from '../nav';
import { MANA, RoundAlarm, Segmented, Stepper, useWakeLock } from '../ui';

/** Случайность для кубиков — криптографическая: чтобы ни у кого не было сомнений в честности броска. */
const fairRng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

/** В режиме «5 минут» экран отпускается после стольких миллисекунд без касаний. */
const IDLE_MS = 5 * 60_000;

/**
 * Куда смотрит плитка игрока, если телефон лежит в центре стола.
 * 180 — игрок сидит напротив (сверху), 90 — слева, −90 — справа, 0 — снизу.
 */
interface Seat {
  rot: 0 | 90 | -90 | 180;
  wide?: boolean;
}

function seatsFor(n: number): Seat[] {
  const sides = (k: number): Seat[] => Array.from({ length: k }, (_, i) => ({ rot: i % 2 === 0 ? 90 : -90 }));
  if (n === 2) return [{ rot: 180 }, { rot: 0 }];
  // При нечётном числе один игрок сидит в торце стола — его плитка во всю ширину сверху.
  if (n % 2 === 1) return [{ rot: 180, wide: true }, ...sides(n - 1)];
  return sides(n);
}

const confirmReset = (g: LifeGame, text: string) => !inProgress(g) || confirm(text);

/** Счётчик открыт из турнира (#/life/<id>): сигнал таймера раунда должен прозвучать и здесь. */
function TournamentAlarm() {
  const { tournaments } = useAppState();
  const id = location.hash.match(/^#\/life\/(.+)$/)?.[1];
  return <RoundAlarm t={id ? tournaments.find((x) => x.id === id) : undefined} />;
}

export function Life() {
  const game = useLifeGame();
  const settings = useLifeSettings();
  const [panel, setPanel] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);

  // Экран не гаснет — по настройке. В режиме «5 минут» блокировку держим, пока по экрану тапают.
  const [awake, setAwake] = useState(true);
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touch = () => {
    if (settings.screen !== 'idle') return;
    setAwake(true);
    clearTimeout(idle.current);
    idle.current = setTimeout(() => setAwake(false), IDLE_MS);
  };
  useEffect(() => {
    touch();
    return () => clearTimeout(idle.current);
  }, [settings.screen]);
  useWakeLock(settings.screen === 'always' || (settings.screen === 'idle' && awake));

  // Уходя со счётчика, выходим из полноэкранного режима.
  useEffect(
    () => () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    },
    [],
  );

  const seats = seatsFor(game.players.length);
  const playerIndex = panel ? game.players.findIndex((p) => p.id === panel) : -1;
  const player = game.players[playerIndex];

  return (
    <div
      className={`life-screen bg-${settings.bg} tiles-${settings.tiles} ${game.players.length === 2 ? 'duo' : ''}`}
      onPointerDownCapture={touch}
    >
      <TournamentAlarm />
      <div className="life-board">
        {game.players.map((p, i) => (
          <LifeTile key={p.id} game={game} player={p} index={i} seat={seats[i]} onOpen={() => setPanel(p.id)} />
        ))}
      </div>

      <button type="button" className="life-menu-btn" aria-label={tr('Меню счётчика')} onClick={() => setMenu(true)}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </button>

      {player && <PlayerPanel game={game} player={player} rot={seats[playerIndex].rot} onClose={() => setPanel(null)} />}
      {menu && <LifeMenu game={game} settings={settings} onClose={() => setMenu(false)} />}
    </div>
  );
}

// ---------- Плитка игрока ----------

/** Кнопка ±1: тап меняет на единицу, удержание — повторяет, пока палец на экране. */
function useHoldRepeat(step: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const repeat = (delay: number) => {
    timer.current = setTimeout(() => {
      step();
      repeat(110);
    }, delay);
  };
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.button !== 0) return;
      step();
      stop();
      repeat(450);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // Клавиатура (Enter/пробел) даёт click без pointerdown.
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) step();
    },
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
  };
}

function LifeTile({
  game,
  player: p,
  index,
  seat,
  onOpen,
}: {
  game: LifeGame;
  player: LifePlayer;
  index: number;
  seat: Seat;
  onOpen: () => void;
}) {
  // Сумма последних изменений («−7»): показываем, пока тапают, и прячем через пару секунд.
  const [delta, setDelta] = useState(0);
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hide.current), []);
  const add = (d: number) => {
    setLifeGame((g) => changeLife(g, p.id, d));
    setDelta((x) => x + d);
    clearTimeout(hide.current);
    hide.current = setTimeout(() => setDelta(0), 2000);
  };
  const minus = useHoldRepeat(() => add(-1));
  const plus = useHoldRepeat(() => add(1));

  const { out, why } = playerOut(game, p);
  const chips: ReactNode[] = [];
  if (game.monarch === p.id) chips.push(<span key="m">👑 {tr('Монарх')}</span>);
  if (game.initiative === p.id) chips.push(<span key="i">🏰 {tr('Инициатива')}</span>);
  if (p.tax > 0) chips.push(<span key="t">{tr('Налог {n}', { n: p.tax })}</span>);
  for (const c of p.counters) chips.push(<span key={c.id}>{`${counterLabel(c)} ${c.value}`}</span>);
  for (const src of game.players) {
    const dmg = p.cmdDamage[src.id] ?? 0;
    if (dmg > 0)
      chips.push(
        <span key={`d-${src.id}`} className={dmg >= COMMANDER_LETHAL - 5 ? 'hot' : ''}>
          ⚔ {src.name} {dmg}
        </span>,
      );
  }

  return (
    <div
      className={`life-tile ${seat.wide ? 'wide' : ''} ${out ? 'out' : ''}`}
      style={{ '--mana': MANA[index % MANA.length] } as CSSProperties}
    >
      <div className={`life-frame rot${seat.rot < 0 ? 'm90' : seat.rot}`}>
        <button type="button" className="life-name" onClick={onOpen} aria-label={tr('{name}: каунтеры и настройки', { name: p.name })}>
          <i aria-hidden="true" />
          <span className="ellipsis">{p.name}</span>
          <b aria-hidden="true">⋯</b>
        </button>

        <div className="life-main">
          <button type="button" className="life-tap" aria-label={tr('{name}: минус 1', { name: p.name })} {...minus}>
            −
          </button>
          <div className="life-value" aria-live="polite" aria-label={`${p.name}: ${p.life}`}>
            {p.life}
            {delta !== 0 && <span className={`life-delta ${delta > 0 ? 'up' : 'down'}`}>{delta > 0 ? `+${delta}` : delta}</span>}
          </div>
          <button type="button" className="life-tap" aria-label={tr('{name}: плюс 1', { name: p.name })} {...plus}>
            +
          </button>
        </div>

        {out ? (
          <button type="button" className="life-chips out" onClick={onOpen}>
            {tr('Выбыл: {why}', { why: why ?? '' })}
          </button>
        ) : (
          chips.length > 0 && (
            <button type="button" className="life-chips" onClick={onOpen}>
              {chips}
            </button>
          )
        )}
      </div>
    </div>
  );
}

// ---------- Общие элементы панелей ----------

/** Сколько длится закрытие панели: столько же, сколько переход в styles.css. */
const SHEET_CLOSE_MS = 180;

/**
 * Панель выезжает от края и уезжает обратно. `rot` поворачивает её к игроку, который её открыл:
 * сидящий напротив или сбоку читает своё меню не вверх ногами.
 */
function Sheet({
  title,
  onClose,
  rot = 0,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  rot?: Seat['rot'];
  children: ReactNode;
}) {
  const [closing, setClosing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const close = () => {
    if (closing) return;
    setClosing(true);
    timer.current = setTimeout(onClose, SHEET_CLOSE_MS);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className={`sheet-backdrop rot${rot < 0 ? 'm90' : rot} ${closing ? 'closing' : ''}`} onClick={close}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label={tr('Закрыть')} onClick={close}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CounterRow({
  label,
  value,
  onChange,
  hint,
  danger,
  onRemove,
}: {
  label: ReactNode;
  value: number;
  onChange: (d: number) => void;
  hint?: ReactNode;
  danger?: boolean;
  onRemove?: () => void;
}) {
  return (
    <div className={`counter-row ${danger ? 'danger' : ''}`}>
      <div className="grow">
        <div className="ellipsis">{label}</div>
        {hint && <small className="muted">{hint}</small>}
      </div>
      <button type="button" className="round-btn" aria-label={tr('Меньше')} onClick={() => onChange(-1)}>
        −
      </button>
      <span className="counter-value">{value}</span>
      <button type="button" className="round-btn" aria-label={tr('Больше')} onClick={() => onChange(1)}>
        +
      </button>
      {onRemove && (
        <button type="button" className="icon-btn" aria-label={tr('Убрать каунтер')} onClick={onRemove}>
          ✕
        </button>
      )}
    </div>
  );
}

// ---------- Панель игрока ----------

function PlayerPanel({
  game,
  player: p,
  rot,
  onClose,
}: {
  game: LifeGame;
  player: LifePlayer;
  rot: Seat['rot'];
  onClose: () => void;
}) {
  const set = (fn: (g: LifeGame) => LifeGame) => setLifeGame(fn);
  const opponents = game.players.filter((x) => x.id !== p.id);
  const missing = STANDARD_COUNTERS.filter((k) => !p.counters.some((c) => c.kind === k));
  const { why } = playerOut(game, p);

  const rename = () => {
    const name = prompt(tr('Имя игрока'), p.name);
    if (name !== null) set((g) => renamePlayer(g, p.id, name));
  };
  const addCustom = () => {
    const name = prompt(tr('Название каунтера'), '')?.trim().slice(0, MAX_NAME);
    if (name) set((g) => addCounter(g, p.id, 'custom', name));
  };

  return (
    <Sheet
      onClose={onClose}
      rot={rot}
      title={
        <button type="button" className="sheet-title-btn" onClick={rename}>
          {p.name} <small className="muted">· {tr('изменить имя')}</small>
        </button>
      }
    >
      {why && <p className="notice warn">{tr('Выбыл: {why}', { why })}</p>}

      <section className="sheet-section">
        <div className="panel-life">
          <button type="button" className="btn ghost" onClick={() => set((g) => changeLife(g, p.id, -5))}>
            −5
          </button>
          <button type="button" className="round-btn big" aria-label={tr('Минус 1')} onClick={() => set((g) => changeLife(g, p.id, -1))}>
            −
          </button>
          <strong>{p.life}</strong>
          <button type="button" className="round-btn big" aria-label={tr('Плюс 1')} onClick={() => set((g) => changeLife(g, p.id, 1))}>
            +
          </button>
          <button type="button" className="btn ghost" onClick={() => set((g) => changeLife(g, p.id, 5))}>
            +5
          </button>
        </div>
        <div className="toggle-row">
          <button
            type="button"
            className={`btn ghost small ${game.monarch === p.id ? 'on' : ''}`}
            aria-pressed={game.monarch === p.id}
            onClick={() => set((g) => toggleMonarch(g, p.id))}
          >
            👑 {tr('Монарх')}
          </button>
          <button
            type="button"
            className={`btn ghost small ${game.initiative === p.id ? 'on' : ''}`}
            aria-pressed={game.initiative === p.id}
            onClick={() => set((g) => toggleInitiative(g, p.id))}
          >
            🏰 {tr('Инициатива')}
          </button>
        </div>
      </section>

      <section className="sheet-section">
        <h3>{tr('Урон от командиров')}</h3>
        <p className="hint">{tr('Снимается и с жизни. {n} урона от одного командира — проигрыш.', { n: COMMANDER_LETHAL })}</p>
        {opponents.map((o) => {
          const dmg = p.cmdDamage[o.id] ?? 0;
          return (
            <CounterRow
              key={o.id}
              label={o.name}
              value={dmg}
              danger={dmg >= COMMANDER_LETHAL}
              onChange={(d) => set((g) => commanderDamage(g, p.id, o.id, d))}
            />
          );
        })}
      </section>

      <section className="sheet-section">
        <h3>{tr('Свой командир')}</h3>
        <CounterRow
          label={tr('Налог командира')}
          hint={
            p.tax > 0
              ? tr('Следующий каст дороже на {n} маны', { n: p.tax * 2 })
              : tr('Сколько раз возвращался в командную зону')
          }
          value={p.tax}
          onChange={(d) => set((g) => changeTax(g, p.id, d))}
        />
      </section>

      <section className="sheet-section">
        <h3>{tr('Каунтеры')}</h3>
        {p.counters.map((c) => (
          <CounterRow
            key={c.id}
            label={counterLabel(c)}
            value={c.value}
            danger={c.kind === 'poison' && c.value >= 10}
            hint={c.kind === 'poison' ? tr('10 яда — проигрыш') : undefined}
            onChange={(d) => set((g) => changeCounter(g, p.id, c.id, d))}
            onRemove={() => set((g) => removeCounter(g, p.id, c.id))}
          />
        ))}
        <div className="toggle-row">
          {missing.map((k) => (
            <button key={k} type="button" className="btn ghost small" onClick={() => set((g) => addCounter(g, p.id, k))}>
              + {COUNTER_LABEL[k]}
            </button>
          ))}
          <button type="button" className="btn ghost small" onClick={addCustom}>
            + {tr('Свой…')}
          </button>
        </div>
      </section>
    </Sheet>
  );
}

// ---------- Меню счётчика ----------

const SCREEN_OPTIONS: { value: ScreenMode; label: string }[] = [
  { value: 'always', label: 'Не гаснет' },
  { value: 'idle', label: '5 минут' },
  { value: 'never', label: 'Как обычно' },
];

const SCREEN_HINT: Record<ScreenMode, string> = {
  always: 'Экран горит всё время, пока открыт счётчик. Удобно, но батарея садится быстрее всего.',
  idle: 'Экран горит, пока по нему тапают, и гаснет как обычно через 5 минут без касаний.',
  never: 'Экран гаснет по настройкам телефона. Самый экономный режим.',
};

const BG_LABEL: Record<LifeBg, string> = {
  forest: 'Лес',
  plains: 'Равнина',
  island: 'Остров',
  swamp: 'Болото',
  mountain: 'Гора',
  wastes: 'Пустошь',
};

const TILES_OPTIONS: { value: LifeTiles; label: string }[] = [
  { value: 'line', label: 'Контур' },
  { value: 'fill', label: 'Заливка' },
  { value: 'bare', label: 'Без рамок' },
];

/** Подписи вариантов хранятся по-русски и переводятся при показе. */
const translated = <T,>(options: { value: T; label: string }[]) => options.map((o) => ({ ...o, label: tr(o.label) }));

type Roll = { id: number; title: string; value: string; note?: string };

function LifeMenu({ game, settings, onClose }: { game: LifeGame; settings: LifeSettings; onClose: () => void }) {
  const { screen } = settings;
  const canUndo = useCanUndoLife();
  const [roll, setRoll] = useState<Roll | null>(null);
  const show = (title: string, value: string, note?: string) =>
    setRoll((r) => ({ id: (r?.id ?? 0) + 1, title, value, note }));

  const restart = (count: number, start: number) => {
    if (!confirmReset(game, tr('Начать новую партию? Текущий счёт сбросится.'))) return;
    setLifeGame(
      newLifeGame(
        count,
        start,
        game.players.map((p) => p.name),
      ),
    );
  };

  const dayNight =
    game.dayNight === 'day' ? `☀ ${tr('День')}` : game.dayNight === 'night' ? `☾ ${tr('Ночь')}` : tr('Не начались');

  return (
    <Sheet title={tr('Меню')} onClose={onClose}>
      <section className="sheet-section">
        <div className="toggle-row">
          <button type="button" className="btn ghost" disabled={!canUndo} onClick={undoLife}>
            ↶ {tr('Отменить последнее')}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              if (confirmReset(game, tr('Начать партию заново? Жизни и каунтеры сбросятся.'))) {
                setLifeGame(resetLife);
                onClose();
              }
            }}
          >
            {tr('Заново')}
          </button>
        </div>
      </section>

      <section className="sheet-section">
        <h3>{tr('Кубик')}</h3>
        <div className="dice-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={() => show(tr('Монетка'), rollDie(2, fairRng) === 1 ? tr('Орёл') : tr('Решка'))}
          >
            {tr('Монетка')}
          </button>
          <button type="button" className="btn ghost" onClick={() => show(tr('Кубик d6'), String(rollDie(6, fairRng)))}>
            d6
          </button>
          <button type="button" className="btn ghost" onClick={() => show(tr('Кубик d20'), String(rollDie(20, fairRng)))}>
            d20
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() =>
              show(
                tr('Кубик на первый ход'),
                game.players[rollDie(game.players.length, fairRng) - 1].name,
                tr('Ходить или брать карту?'),
              )
            }
          >
            {tr('Первый ход')}
          </button>
        </div>
        {roll && (
          <div key={roll.id} className="dice-result" role="status">
            <span className="muted">{roll.title}</span>
            <strong>{roll.value}</strong>
            {roll.note && <em>{roll.note}</em>}
          </div>
        )}
      </section>

      <section className="sheet-section">
        <h3>{tr('За столом')}</h3>
        <div className="counter-row">
          <div className="grow">{tr('День и ночь')}</div>
          <button type="button" className="btn ghost small" onClick={() => setLifeGame(cycleDayNight)}>
            {dayNight}
          </button>
          {game.dayNight && (
            <button type="button" className="icon-btn" aria-label={tr('Сбросить день и ночь')} onClick={() => setLifeGame(clearDayNight)}>
              ✕
            </button>
          )}
        </div>
        <CounterRow
          label={tr('Шторм')}
          hint={tr('Заклинания за этот ход')}
          value={game.storm}
          onChange={(d) => setLifeGame((g) => changeStorm(g, d))}
          onRemove={game.storm > 0 ? () => setLifeGame((g) => changeStorm(g, -g.storm)) : undefined}
        />
      </section>

      <section className="sheet-section">
        <h3>{tr('Партия')}</h3>
        <div className="field row spread">
          <label>{tr('Игроков')}</label>
          <Stepper
            label={tr('Число игроков')}
            value={game.players.length}
            min={LIFE_PLAYERS_RANGE.min}
            max={LIFE_PLAYERS_RANGE.max}
            onChange={(n) => restart(n, game.start)}
          />
        </div>
        <div className="field">
          <label>{tr('Стартовая жизнь')}</label>
          <Segmented
            value={String(game.start)}
            options={LIFE_START_OPTIONS.map((v) => ({ value: String(v), label: v === 40 ? '40 · Commander' : String(v) }))}
            onChange={(v) => restart(game.players.length, Number(v))}
          />
        </div>
        <p className="hint">{tr('Имя игрока меняется в его панели: нажмите на имя на плитке.')}</p>
      </section>

      <section className="sheet-section">
        <h3>{tr('Оформление')}</h3>
        <div className="bg-picks" role="radiogroup" aria-label={tr('Фон стола')}>
          {LIFE_BGS.map((bg) => (
            <button
              key={bg}
              type="button"
              role="radio"
              aria-checked={settings.bg === bg}
              className={`bg-pick ${settings.bg === bg ? 'on' : ''}`}
              onClick={() => setLifeSettings({ bg })}
            >
              <i className={`bg-${bg}`} aria-hidden="true" />
              {tr(BG_LABEL[bg])}
            </button>
          ))}
        </div>
        <p className="hint">
          {settings.bg === 'wastes'
            ? tr('Пустошь — чисто чёрный фон, самый экономный: на OLED-экране чёрные точки не светятся.')
            : tr('Фон тёмный и неподвижный. Если важна батарея, выберите Пустошь: она чисто чёрная.')}
        </p>
        <div className="field">
          <label>{tr('Плитки игроков')}</label>
          <Segmented value={settings.tiles} options={translated(TILES_OPTIONS)} onChange={(v) => setLifeSettings({ tiles: v })} />
        </div>
      </section>

      <section className="sheet-section">
        <h3>{tr('Экран')}</h3>
        <Segmented value={screen} options={translated(SCREEN_OPTIONS)} onChange={(v) => setLifeSettings({ screen: v })} />
        <p className="hint">{tr(SCREEN_HINT[screen])}</p>
        {document.fullscreenEnabled && (
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
              else void document.documentElement.requestFullscreen().catch(() => {});
              onClose();
            }}
          >
            {tr('Во весь экран')}
          </button>
        )}
      </section>

      <a className="btn text" href={lifeBackHref().href}>
        {lifeBackHref().label}
      </a>
    </Sheet>
  );
}
