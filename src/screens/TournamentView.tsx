import { locale, tr } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import {
  advancePlayoff,
  canAdvancePlayoff,
  finalStandings,
  playoffChampion,
  playoffOptions,
  plannedPlayoff,
  setPlayoffResult,
  stageLabel,
  startPlayoff,
  tableWinner,
  undoPlayoffRound,
} from '../engine/playoff';
import { computeStandings, type Standing } from '../engine/standings';
import {
  addPlayer,
  enoughPlayers,
  missingResults,
  noResultsYet,
  repeatTables,
  reshuffleSeating,
  setFinished,
  setPlayoffSize,
  setResult,
  setTotalRounds,
  startNextRound,
  swapPlayers,
  toggleDrop,
  undoLastRound,
} from '../engine/tournament';
import {
  activeRoundTimer,
  adjustRoundTimer,
  formatClock,
  isStopwatchRunning,
  isTimerRunning,
  pauseRoundTimer,
  resetDraftClock,
  resetRoundTimer,
  roundMinutes,
  setRoundMinutes,
  startDraftClock,
  startRoundTimer,
  stopDraftClock,
  stopwatchElapsed,
  timerRemaining,
} from '../engine/timer';
import {
  MIN_PLAYERS,
  ROUND_MINUTES_RANGE,
  type Player,
  type Result,
  type Round,
  type Table,
  type Tournament,
} from '../engine/types';
import { resultsText, shareImage, shareText, type ShareOutcome } from '../share';
import { lifeHref } from '../nav';
import { ensureRosterPlayer, saveBackupFile, updateTournament, useAppState, useSafety } from '../store';
import {
  Avatar,
  downloadFile,
  durationLabel,
  FORMAT_LABEL,
  pct,
  playersLabel,
  playoffLabel,
  PlayoffPicker,
  Segmented,
  Stepper,
  TopBar,
  RoundAlarm,
  useNow,
  useWakeLock,
} from '../ui';

type Tab = 'seating' | 'rounds' | 'playoff' | 'standings';

interface Ctx {
  player: (id: string) => Player;
  color: (id: string) => number;
}

const PAST_ROUND_WARNING = () =>
  tr('Этот раунд уже закончился. Новый результат пересчитает таблицу, но пары следующих раундов останутся прежними. Изменить?');

export function TournamentView({ id }: { id: string }) {
  const { tournaments } = useAppState();
  const t = tournaments.find((x) => x.id === id);
  const [tab, setTab] = useState<Tab | null>(null);
  const [roundSel, setRoundSel] = useState<number | null>(null);
  const [swapMode, setSwapMode] = useState(false);
  const [board, setBoard] = useState<{ title: string; tables: Table[] } | null>(null);

  if (!t) {
    return (
      <div className="page">
        <TopBar title={tr('Турнир не найден')} />
        <p className="empty">{tr('Возможно, он был удалён или создан на другом устройстве.')}</p>
      </div>
    );
  }

  const byId = new Map(t.players.map((p) => [p.id, p]));
  const colorOf = new Map(t.players.map((p, i) => [p.id, i]));
  const ctx: Ctx = { player: (pid) => byId.get(pid)!, color: (pid) => colorOf.get(pid) ?? 0 };
  const update = (fn: (x: Tournament) => Tournament) => updateTournament(id, fn);

  const playoff = t.playoff;
  const started = t.rounds.length > 0;
  const last = t.rounds.at(-1);
  const round = t.rounds.find((r) => r.number === (roundSel ?? last?.number));
  // Считаем пустые столы во всех раундах: результат прошлого раунда можно снять при правке.
  const missing = missingResults(t);
  const pending = missing.length;
  const missingPast = [...new Set(missing.filter((m) => m.round !== last?.number).map((m) => m.round))];
  // Швейцарку можно править, пока турнир не завершён и не начат плей-офф (он посеян по её итогам).
  const swissOpen = !t.finished && !playoff;
  const isCurrent = !!round && round === last;
  const standings = computeStandings(t);
  const final = finalStandings(t);
  const champion = playoffChampion(t);
  const activeTab = tab ?? (playoff ? 'playoff' : started ? 'rounds' : 'seating');

  const tabs: { value: Tab; label: string }[] = [];
  if (started) tabs.push({ value: 'rounds', label: tr('Раунды') });
  if (playoff) tabs.push({ value: 'playoff', label: tr('Плей-офф') });
  if (started) tabs.push({ value: 'standings', label: tr('Таблица') });
  if (t.format === 'draft') tabs.push({ value: 'seating', label: tr('Рассадка') });

  const nextRound = () => {
    // Раунд 1 начинается — значит, драфт закончился: останавливаем его секундомер.
    update((x) => startNextRound(x.rounds.length === 0 ? stopDraftClock(x, Date.now()) : x));
    setRoundSel(null);
    setSwapMode(false);
    setTab('rounds');
  };

  const finish = () => {
    update((x) => setFinished(x, true));
    setTab(playoff ? 'playoff' : 'standings');
    window.scrollTo(0, 0);
  };
  const tooFew = !enoughPlayers(t);
  const planned = plannedPlayoff(t);
  const settingsOpen = !t.finished && !playoff && noResultsYet(t);

  let cta;
  if (t.finished) {
    cta = (
      <button className="btn ghost big" type="button" onClick={() => update((x) => setFinished(x, false))}>
        {tr('Исправить результаты')}
      </button>
    );
  } else if (playoff) {
    const lastP = playoff.rounds.at(-1)!;
    const undecided = lastP.tables.filter((tb) => !tableWinner(tb)).length;
    if (champion) {
      cta = (
        <button className="btn primary big" type="button" onClick={finish}>
          {tr('Завершить турнир')}
        </button>
      );
    } else if (canAdvancePlayoff(t)) {
      cta = (
        <button className="btn primary big" type="button" onClick={() => update(advancePlayoff)}>
          {stageLabel(lastP.tables.length / 2, t.format)} →
        </button>
      );
    } else {
      cta = (
        <button className="btn primary big" type="button" disabled>
          {tr('Ждём победителей: {n}', { n: undecided })}
        </button>
      );
    }
  } else if (tooFew && (!started || (pending === 0 && t.rounds.length < t.totalRounds))) {
    cta = started ? (
      <button className="btn primary big" type="button" onClick={finish}>
        {tr('Завершить турнир')}
      </button>
    ) : (
      <button className="btn primary big" type="button" disabled>
        {tr('Мало игроков для раунда')}
      </button>
    );
  } else if (!started) {
    cta = (
      <button className="btn primary big" type="button" onClick={nextRound}>
        {tr('Начать раунд 1')}
      </button>
    );
  } else if (pending > 0) {
    cta = (
      <button className="btn primary big" type="button" disabled>
        {tr('Ждём результаты: {n}', { n: pending })}
        {missingPast.length > 0 && ` (${tr('раунд {list}', { list: missingPast.join(', ') })})`}
      </button>
    );
  } else if (t.rounds.length < t.totalRounds) {
    cta = (
      <button className="btn primary big" type="button" onClick={nextRound}>
        {tr('Раунд {n}', { n: t.rounds.length + 1 })} →
      </button>
    );
  } else if (planned) {
    cta = (
      <button
        className="btn primary big"
        type="button"
        onClick={() => {
          update((x) => startPlayoff(x, planned));
          setTab('playoff');
          window.scrollTo(0, 0);
        }}
      >
        {tr('Плей-офф')}: {playoffLabel(t.format, planned).toLowerCase()} →
      </button>
    );
  } else {
    cta = (
      <button className="btn primary big" type="button" onClick={finish}>
        {tr('Завершить турнир')}
      </button>
    );
  }

  const repeats = round ? repeatTables(t, round.number) : new Set<number>();
  const swappablePlayers = round
    ? round.tables
        .filter((tb) => tb.playerIds.length === 1 || !tb.result)
        .reduce((n, tb) => n + tb.playerIds.length, 0)
    : 0;
  const canSwap = swissOpen && isCurrent && swappablePlayers >= 2;

  return (
    <div className="page with-cta">
      {/* Сигнал таймера звучит на любой вкладке турнира, а не только на «Раундах». */}
      <RoundAlarm t={t} />
      <TopBar
        title={t.name}
        sub={
          <>
            <span className={`badge ${t.format}`}>{FORMAT_LABEL[t.format]}</span> {playersLabel(t.players.length)} ·{' '}
            {tr('{n} р.', { n: t.totalRounds })}
            {(playoff || t.playoffSize) && ` + ${playoffLabel(t.format, playoff ? playoff.seeds.length : t.playoffSize!).toLowerCase()}`}
          </>
        }
      />

      {t.finished && <Winner standings={final} ctx={ctx} playoff={!!champion} />}
      {t.finished && <BackupReminder />}

      {tabs.length > 1 && (
        <Segmented
          value={activeTab}
          options={tabs}
          onChange={(v) => {
            setTab(v);
            setSwapMode(false);
          }}
        />
      )}

      {activeTab === 'seating' && (
        <>
          <DraftClock t={t} update={update} />
          <Seating t={t} ctx={ctx} />
          {!started && (
            <>
              <button className="btn ghost" type="button" onClick={() => update((x) => reshuffleSeating(x))}>
                {tr('Перемешать места')}
              </button>
              <Settings t={t} update={update} />
              <AddPlayer t={t} update={update} />
            </>
          )}
        </>
      )}

      {activeTab === 'rounds' && round && (
        <>
          {t.rounds.length > 1 && (
            <div className="round-pills">
              {t.rounds.map((r) => (
                <button
                  key={r.number}
                  type="button"
                  className={r === round ? 'on' : ''}
                  onClick={() => {
                    setRoundSel(r.number);
                    setSwapMode(false);
                  }}
                >
                  {tr('Раунд {n}', { n: r.number })}
                </button>
              ))}
            </div>
          )}
          {t.rounds.length === 1 && <h2>{tr('Раунд {n}', { n: 1 })}</h2>}

          {swissOpen && isCurrent && <RoundClock key={round.number} t={t} update={update} />}

          <div className="toolbar">
            <button
              type="button"
              className="btn ghost small"
              onClick={() => setBoard({ title: tr('Раунд {n}', { n: round.number }), tables: round.tables })}
            >
              {tr('Показать пары игрокам')}
            </button>
            {swissOpen && isCurrent && (
              <a className="btn ghost small" href={lifeHref(t.id)}>
                {tr('Счётчик жизней')}
              </a>
            )}
            {canSwap && (
              <button
                type="button"
                className={`btn ghost small ${swapMode ? 'on' : ''}`}
                aria-pressed={swapMode}
                onClick={() => setSwapMode(!swapMode)}
              >
                {swapMode ? tr('Готово') : tr('Поменять игроков')}
              </button>
            )}
          </div>

          {swapMode && canSwap ? (
            <SwapRound
              round={round}
              ctx={ctx}
              repeats={repeats}
              commander={t.format === 'commander'}
              onSwap={(a, b) => update((x) => swapPlayers(x, a, b))}
            />
          ) : (
            <div className="tables">
              {round.tables.map((tb) => (
                <TableCard
                  key={`${round.number}-${tb.number}`}
                  t={t}
                  table={tb}
                  ctx={ctx}
                  editable={swissOpen}
                  confirmEdit={isCurrent ? undefined : PAST_ROUND_WARNING()}
                  repeat={repeats.has(tb.number)}
                  onResult={(res) => update((x) => setResult(x, round.number, tb.number, res))}
                />
              ))}
            </div>
          )}

          {settingsOpen && isCurrent && <Settings t={t} update={update} />}

          {playoff && !t.finished && (
            <p className="hint center">{tr('Идёт плей-офф: результаты швейцарки больше не меняются.')}</p>
          )}
          {swissOpen && isCurrent && (t.format === 'draft' || round.number > 1) && (
            <button
              className="btn text"
              type="button"
              onClick={() => {
                if (confirm(tr('Отменить раунд {n}? Паринги и результаты этого раунда будут удалены.', { n: round.number }))) {
                  update(undoLastRound);
                  setRoundSel(null);
                  setSwapMode(false);
                  setTab(null);
                }
              }}
            >
              {tr('Отменить раунд {n}', { n: round.number })}
            </button>
          )}
        </>
      )}

      {activeTab === 'playoff' && playoff && (
        <PlayoffView
          t={t}
          ctx={ctx}
          update={update}
          onShow={(title, tables) => setBoard({ title, tables })}
          onUndone={() => {
            if (playoff.rounds.length <= 1) setTab('rounds');
          }}
        />
      )}

      {activeTab === 'standings' && (
        <>
          <StandingsTable
            t={t}
            standings={champion ? final : standings}
            ctx={ctx}
            onDrop={(pid) => update((x) => toggleDrop(x, pid))}
          />
          {!t.finished && !playoff && <AddPlayer t={t} update={update} />}
          <SharePanel t={t} standings={champion ? final : standings} />
        </>
      )}

      {tooFew && !t.finished && !playoff && (
        <p className="hint center">
          {tr(
            'Для следующего раунда нужно минимум {n} активных игрока — верните кого-нибудь из дропа или завершите турнир.',
            { n: MIN_PLAYERS[t.format] },
          )}
        </p>
      )}

      {board && <PairingsBoard title={board.title} tables={board.tables} ctx={ctx} onClose={() => setBoard(null)} />}

      <div className="cta">{cta}</div>
    </div>
  );
}

type Update = (fn: (x: Tournament) => Tournament) => void;

/** Секундомер драфта: засечь, сколько длился драфт. Ни на что не влияет, только для информации. */
function DraftClock({ t, update }: { t: Tournament; update: Update }) {
  const running = isStopwatchRunning(t.draftClock);
  const now = useNow(running);
  const elapsed = stopwatchElapsed(t.draftClock, now);

  if (t.rounds.length > 0) {
    return elapsed > 0 ? <p className="hint center">{tr('Драфт длился {d}.', { d: durationLabel(elapsed) })}</p> : null;
  }

  return (
    <section className={`card clock ${running ? 'running' : ''}`} aria-label={tr('Время драфта')}>
      <div className="clock-head">
        <span>{tr('Время драфта')}</span>
        {running && <span className="clock-dot" aria-hidden="true" />}
      </div>
      <div className="clock-digits" role="timer">
        {formatClock(elapsed)}
      </div>
      <div className="clock-actions">
        {running ? (
          <button type="button" className="btn ghost" onClick={() => update((x) => stopDraftClock(x, Date.now()))}>
            {tr('Пауза')}
          </button>
        ) : (
          <button type="button" className="btn ghost" onClick={() => update((x) => startDraftClock(x, Date.now()))}>
            {elapsed > 0 ? tr('Продолжить') : tr('Засечь время драфта')}
          </button>
        )}
        {elapsed > 0 && (
          <button
            type="button"
            className="btn text"
            onClick={() => {
              if (confirm(tr('Сбросить время драфта?'))) update(resetDraftClock);
            }}
          >
            {tr('Сброс')}
          </button>
        )}
      </div>
      <p className="hint center">{tr('Секундомер остановится сам, когда вы начнёте раунд 1.')}</p>
    </section>
  );
}

/** Обратный отсчёт текущего раунда. Хранит отметки времени в турнире, поэтому переживает перезагрузку. */
function RoundClock({ t, update }: { t: Tournament; update: Update }) {
  const timer = activeRoundTimer(t);
  const running = isTimerRunning(t);
  const now = useNow(running);
  useWakeLock(running);
  const left = timerRemaining(t, now);
  const over = !!timer && left <= 0;

  return (
    <section className={`card clock compact ${running ? 'running' : ''} ${over ? 'over' : ''}`} aria-label={tr('Время раунда')}>
      <div className="clock-main">
        <div className="grow">
          <div className="clock-head">
            <span>{over ? tr('Время вышло') : tr('Время раунда {n}', { n: t.rounds.length })}</span>
            {timer && !running && <span className="muted">{tr('Пауза')}</span>}
          </div>
          <div className="clock-digits" role="timer" aria-live="off">
            {formatClock(left, true)}
          </div>
        </div>
        {running ? (
          <button type="button" className="btn ghost" onClick={() => update((x) => pauseRoundTimer(x, Date.now()))}>
            {tr('Пауза')}
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={() => update((x) => startRoundTimer(x, Date.now()))}>
            {timer ? tr('Продолжить') : tr('Старт')}
          </button>
        )}
      </div>
      {over && <p className="hint">{tr('Дополнительное время: доигрывается текущий ход.')}</p>}

      {!timer ? (
        <div className="clock-actions">
          <Stepper
            label={tr('Длительность раунда, минут')}
            value={roundMinutes(t)}
            min={ROUND_MINUTES_RANGE.min}
            max={ROUND_MINUTES_RANGE.max}
            step={ROUND_MINUTES_RANGE.step}
            suffix={tr('мин')}
            onChange={(v) => update((x) => setRoundMinutes(x, v))}
          />
        </div>
      ) : (
        <div className="clock-actions">
          <button type="button" className="btn ghost small" onClick={() => update((x) => adjustRoundTimer(x, -1))}>
            {tr('−1 мин')}
          </button>
          <button type="button" className="btn ghost small" onClick={() => update((x) => adjustRoundTimer(x, 1))}>
            {tr('+1 мин')}
          </button>
          <button
            type="button"
            className="btn text"
            onClick={() => {
              if (confirm(tr('Сбросить таймер раунда?'))) update(resetRoundTimer);
            }}
          >
            {tr('Сброс')}
          </button>
        </div>
      )}
    </section>
  );
}

function Seating({ t, ctx }: { t: Tournament; ctx: Ctx }) {
  const [sel, setSel] = useState<number | null>(null);
  const n = t.seating.length;
  const half = Math.floor(n / 2);
  const opposite = (i: number) => (i < half ? i + half : i < 2 * half ? i - half : null);
  const size = n <= 8 ? 54 : n <= 12 ? 44 : 34;

  return (
    <>
      <div className="ring">
        <div className="ring-table">
          <span>{tr('Драфт-стол')}</span>
          <small>{playersLabel(n)}</small>
        </div>
        {t.seating.map((pid, i) => {
          const angle = (i / n) * 2 * Math.PI - Math.PI / 2;
          const p = ctx.player(pid);
          const lit = sel !== null && (sel === i || opposite(sel) === i);
          return (
            <button
              key={pid}
              type="button"
              className={`seat ${lit ? 'lit' : ''} ${sel !== null && !lit ? 'dim' : ''}`}
              style={{ left: `${50 + 41 * Math.cos(angle)}%`, top: `${50 + 41 * Math.sin(angle)}%` }}
              onClick={() => setSel(sel === i ? null : i)}
            >
              <span className="seat-avatar">
                <Avatar index={ctx.color(pid)} name={p.name} size={size} />
                <i>{i + 1}</i>
              </span>
              <span className="seat-name">{p.name}</span>
            </button>
          );
        })}
      </div>
      <p className="hint center">
        {tr(
          'Места идут по часовой стрелке. В раунде 1 каждый играет с сидящим напротив — нажмите на игрока, чтобы увидеть его соперника.',
        )}
        {n % 2 === 1 && ' ' + tr('Игрок на последнем месте в первом раунде отдыхает (бай).')}
      </p>
    </>
  );
}

/** Карточка стола: выбирает вид по числу игроков и формату. */
function TableCard({ t, ...props }: TableProps & { t: Tournament }) {
  if (props.table.playerIds.length === 1) return <ByeTable table={props.table} ctx={props.ctx} />;
  return t.format === 'draft' ? <DuelTable {...props} /> : <PodTable {...props} />;
}

interface TableProps {
  table: Table;
  ctx: Ctx;
  editable: boolean;
  /** Если задан — перед правкой уже введённого результата спрашиваем подтверждение. */
  confirmEdit?: string;
  repeat?: boolean;
  /** Плей-офф: ничья не годится, нужен победитель. */
  requireWinner?: boolean;
  onResult: (r: Result | null) => void;
}

/**
 * Защита от случайных нажатий: введённый результат «запирается», и поменять его можно только
 * через кнопку «Изменить». Так прокрутка списка пальцем не испортит счёт соседнего стола.
 */
function useLock(done: boolean, editable: boolean, confirmEdit?: string) {
  const [open, setOpen] = useState(false);
  return {
    locked: !editable || (done && !open),
    canUnlock: editable && done && !open,
    canLock: editable && done && open,
    unlock: () => {
      if (!confirmEdit || confirm(confirmEdit)) setOpen(true);
    },
    lock: () => setOpen(false),
  };
}

function TableHead({
  title,
  status,
  repeat,
  lock,
}: {
  title: string;
  status: string;
  repeat?: boolean;
  lock: ReturnType<typeof useLock>;
}) {
  return (
    <div className="table-head">
      <span>
        {title}
        {repeat && <span className="tag warn">{tr('Повторная встреча')}</span>}
      </span>
      <span className="table-status">
        <span className="muted">{status}</span>
        {lock.canUnlock && (
          <button type="button" className="link-btn" onClick={lock.unlock}>
            {tr('Изменить')}
          </button>
        )}
        {lock.canLock && (
          <button type="button" className="link-btn" onClick={lock.lock}>
            {tr('Готово')}
          </button>
        )}
      </span>
    </div>
  );
}

function DuelTable({ table, ctx, editable, confirmEdit, repeat, requireWinner, onResult }: TableProps) {
  const init = table.result?.kind === 'duel' ? table.result : null;
  const [score, setScore] = useState<(number | null)[]>(init ? [...init.wins] : [null, null]);
  const [drawn, setDrawn] = useState(init?.draws ?? 0);

  // Актуальный счёт держим в ref: два быстрых нажатия подряд не должны затирать друг друга.
  const latest = useRef({ score, drawn });
  const done = score[0] !== null && score[1] !== null;
  const lock = useLock(done, editable, confirmEdit);

  const emit = (next: (number | null)[], d: number) => {
    latest.current = { score: next, drawn: d };
    setScore(next);
    setDrawn(d);
    const [a, b] = next;
    const complete = a !== null && b !== null;
    onResult(complete ? { kind: 'duel', wins: [a, b], ...(d ? { draws: d } : {}) } : null);
    if (complete) lock.lock();
  };

  const pick = (side: number, value: number) => {
    const next = [...latest.current.score];
    next[side] = next[side] === value ? null : value;
    // Матч до двух побед: 2–2 невозможен, поэтому сбрасываем счёт соперника.
    if (next[0] === 2 && next[1] === 2) next[1 - side] = null;
    emit(next, latest.current.drawn);
  };

  const tie = done && score[0] === score[1];
  let status = tr('Введите счёт');
  if (done && requireWinner && tie) status = tr('Нужен победитель');
  else if (done) status = `${score[0]}–${score[1]}${drawn ? `–${drawn}` : ''}${tie ? tr(', ничья') : ''}`;

  return (
    <div className={`card table-card ${done && !(requireWinner && tie) ? 'done' : ''}`}>
      <TableHead title={tr('Стол {n}', { n: table.number })} status={status} repeat={repeat} lock={lock} />
      {table.playerIds.map((pid, side) => {
        const p = ctx.player(pid);
        const won = done && score[side]! > score[1 - side]!;
        return (
          <div className={`duel-row ${won ? 'won' : ''}`} key={pid}>
            <Avatar index={ctx.color(pid)} name={p.name} />
            <span className="grow ellipsis">{p.name}</span>
            <div className="score" role="group" aria-label={tr('Выигранные игры: {name}', { name: p.name })}>
              {[0, 1, 2].map((v) => (
                <button
                  key={v}
                  type="button"
                  className={score[side] === v ? 'on' : ''}
                  disabled={lock.locked}
                  onClick={() => pick(side, v)}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {!lock.locked && (
        <button
          type="button"
          className={`btn ghost small ${drawn ? 'on' : ''}`}
          aria-pressed={drawn > 0}
          onClick={() => emit(latest.current.score, latest.current.drawn ? 0 : 1)}
        >
          {tr('Была ничейная игра')}
          {drawn ? ' ✓' : ''}
        </button>
      )}
    </div>
  );
}

function PodTable({ table, ctx, editable, confirmEdit, repeat, requireWinner, onResult }: TableProps) {
  const res = table.result?.kind === 'pod' ? table.result : null;
  const winner = res?.winnerId ?? null;
  const draw = !!res && res.winnerId === null;
  const lock = useLock(!!res, editable, confirmEdit);

  const set = (r: Result | null) => {
    onResult(r);
    if (r) lock.lock();
  };

  return (
    <div className={`card table-card ${res ? 'done' : ''}`}>
      <TableHead
        title={tr('Стол {n}', { n: table.number })}
        status={res ? (draw ? tr('Ничья') : tr('Сыграно')) : tr('Выберите победителя')}
        repeat={repeat}
        lock={lock}
      />
      {table.playerIds.map((pid, i) => {
        const p = ctx.player(pid);
        return (
          <button
            key={pid}
            type="button"
            className={`pod-row ${winner === pid ? 'won' : ''}`}
            disabled={lock.locked}
            aria-pressed={winner === pid}
            onClick={() => set(winner === pid ? null : { kind: 'pod', winnerId: pid })}
          >
            <span className="turn" title={tr('Порядок хода')}>
              {i + 1}
            </span>
            <Avatar index={ctx.color(pid)} name={p.name} />
            <span className="grow ellipsis">{p.name}</span>
            {winner === pid && <span className="crown">{tr('Победа')}</span>}
          </button>
        );
      })}
      {!requireWinner && (
        <button
          type="button"
          className={`btn ghost small ${draw ? 'on' : ''}`}
          disabled={lock.locked}
          aria-pressed={draw}
          onClick={() => set(draw ? null : { kind: 'pod', winnerId: null })}
        >
          {tr('Ничья')}
        </button>
      )}
    </div>
  );
}

function ByeTable({ table, ctx }: { table: Table; ctx: Ctx }) {
  const p = ctx.player(table.playerIds[0]);
  return (
    <div className="card table-card done">
      <div className="table-head">
        <span>{tr('Бай')}</span>
        <span className="muted">{tr('Победа без игры')}</span>
      </div>
      <div className="duel-row">
        <Avatar index={ctx.color(p.id)} name={p.name} />
        <span className="grow ellipsis">{p.name}</span>
      </div>
    </div>
  );
}

/** Ручная правка пар: нажать на двух игроков — они поменяются местами. */
function SwapRound({
  round,
  ctx,
  repeats,
  commander,
  onSwap,
}: {
  round: Round;
  ctx: Ctx;
  repeats: Set<number>;
  commander: boolean;
  onSwap: (a: string, b: string) => void;
}) {
  const [sel, setSel] = useState<string | null>(null);
  const tap = (pid: string) => {
    if (sel === null) setSel(pid);
    else if (sel === pid) setSel(null);
    else {
      onSwap(sel, pid);
      setSel(null);
    }
  };

  return (
    <>
      <p className="notice">
        {tr('Нажмите на двух игроков, чтобы поменять их местами.')}
        {commander && ' ' + tr('Внутри одного стола так меняется порядок хода.')}{' '}
        {tr('Столы с введённым результатом не меняются.')}
      </p>
      <div className="tables">
        {round.tables.map((tb) => {
          const bye = tb.playerIds.length === 1;
          const fixed = !bye && tb.result !== null;
          return (
            <div key={tb.number} className={`card table-card ${fixed ? 'fixed' : ''}`}>
              <div className="table-head">
                <span>
                  {bye ? tr('Бай') : tr('Стол {n}', { n: tb.number })}
                  {repeats.has(tb.number) && <span className="tag warn">{tr('Повторная встреча')}</span>}
                </span>
                {fixed && <span className="muted">{tr('Результат введён')}</span>}
              </div>
              {tb.playerIds.map((pid, i) => {
                const p = ctx.player(pid);
                return (
                  <button
                    key={pid}
                    type="button"
                    aria-label={p.name}
                    className={`pod-row ${sel === pid ? 'picked' : ''}`}
                    disabled={fixed}
                    aria-pressed={sel === pid}
                    onClick={() => tap(pid)}
                  >
                    {commander && !bye && <span className="turn">{i + 1}</span>}
                    <Avatar index={ctx.color(pid)} name={p.name} />
                    <span className="grow ellipsis">{p.name}</span>
                    {sel === pid && <span className="crown">{tr('Выбран')}</span>}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Пары крупным шрифтом: телефон показывают игрокам, каждый ищет себя по имени. */
function PairingsBoard({
  title,
  tables,
  ctx,
  onClose,
}: {
  title: string;
  tables: Table[];
  ctx: Ctx;
  onClose: () => void;
}) {
  useWakeLock(true);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const rows = tables
    .flatMap((tb) =>
      tb.playerIds.map((pid, i) => {
        const others = tb.playerIds.filter((o) => o !== pid).map((o) => ctx.player(o).name);
        let detail = tr('против {name}', { name: others[0] });
        if (tb.playerIds.length === 1) detail = tr('победа без игры');
        else if (tb.playerIds.length > 2) detail = `${tr('ходит {n}-м', { n: i + 1 })} · ${others.join(', ')}`;
        return {
          pid,
          name: ctx.player(pid).name,
          where: tb.playerIds.length === 1 ? tr('Бай') : tr('Стол {n}', { n: tb.number }),
          detail,
        };
      }),
    )
    .sort((a, b) => a.name.localeCompare(b.name, locale()));

  return (
    <div className="board" role="dialog" aria-modal="true" aria-label={tr('Пары: {title}', { title })}>
      <div className="board-head">
        <h2>{title}</h2>
        <button type="button" className="btn ghost" onClick={onClose}>
          {tr('Закрыть')}
        </button>
      </div>
      <ol className="board-list">
        {rows.map((r) => (
          <li key={r.pid}>
            <span className="board-name">{r.name}</span>
            <span className="board-where">{r.where}</span>
            <span className="board-detail">{r.detail}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Настройки до первого результата: число раундов и плей-офф. */
function Settings({ t, update }: { t: Tournament; update: Update }) {
  const active = t.players.filter((p) => !p.dropped).length;
  const options = playoffOptions(t.format, active);
  const value = t.playoffSize && options.includes(t.playoffSize) ? t.playoffSize : 0;
  return (
    <section className="card settings">
      <div className="field row">
        <div className="grow">
          <label>{tr('Раундов')}</label>
          <p className="hint">{tr('Можно менять, пока не введён ни один результат.')}</p>
        </div>
        <Stepper
          label={tr('Раундов')}
          value={t.totalRounds}
          min={Math.max(1, t.rounds.length)}
          max={12}
          onChange={(v) => update((x) => setTotalRounds(x, v))}
        />
      </div>
      <div className="field">
        <label>{tr('Плей-офф')}</label>
        <PlayoffPicker
          format={t.format}
          options={options}
          value={value}
          onChange={(n) => update((x) => setPlayoffSize(x, n))}
        />
      </div>
    </section>
  );
}

function PlayoffView({
  t,
  ctx,
  update,
  onShow,
  onUndone,
}: {
  t: Tournament;
  ctx: Ctx;
  update: Update;
  onShow: (title: string, tables: Table[]) => void;
  onUndone: () => void;
}) {
  const playoff = t.playoff!;
  const lastNumber = playoff.rounds.at(-1)!.number;
  const seed = new Map(playoff.seeds.map((id, i) => [id, i + 1]));
  // В плей-оффе рядом с именем виден посев: (1) — лучший по швейцарке.
  const seeded: Ctx = { ...ctx, player: (pid) => ({ ...ctx.player(pid), name: `${ctx.player(pid).name} (${seed.get(pid)})` }) };

  return (
    <>
      {[...playoff.rounds].reverse().map((r) => {
        const title = stageLabel(r.tables.length, t.format);
        const current = r.number === lastNumber;
        return (
          <section key={r.number} className="playoff-round">
            <div className="toolbar">
              <h2 className="grow">{title}</h2>
              {current && !t.finished && (
                <button type="button" className="btn ghost small" onClick={() => onShow(title, r.tables)}>
                  {tr('Показать пары')}
                </button>
              )}
            </div>
            <div className="tables">
              {r.tables.map((tb) => (
                <TableCard
                  key={`p${r.number}-${tb.number}`}
                  t={t}
                  table={tb}
                  ctx={seeded}
                  editable={!t.finished && current}
                  requireWinner
                  onResult={(res) => update((x) => setPlayoffResult(x, r.number, tb.number, res))}
                />
              ))}
            </div>
          </section>
        );
      })}
      <p className="hint">
        {tr('В скобках — место после швейцарки. Ничья в плей-оффе не засчитывается: нужен победитель.')}
      </p>
      {!t.finished && (
        <button
          className="btn text"
          type="button"
          onClick={() => {
            const only = playoff.rounds.length === 1;
            const msg = only
              ? tr('Отменить плей-офф? Его результаты будут удалены, а швейцарку снова можно будет править.')
              : tr('Отменить стадию «{stage}»? Её результаты будут удалены.', {
                  stage: stageLabel(playoff.rounds.at(-1)!.tables.length, t.format),
                });
            if (confirm(msg)) {
              update(undoPlayoffRound);
              onUndone();
            }
          }}
        >
          {playoff.rounds.length === 1 ? tr('Отменить плей-офф') : tr('Отменить последнюю стадию')}
        </button>
      )}
    </>
  );
}

/** Поздняя регистрация: игрок входит в турнир с нулём очков. Так же возвращают игрока из дропа. */
function AddPlayer({ t, update }: { t: Tournament; update: Update }) {
  const { roster } = useAppState();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const started = t.rounds.length > 0;
  const active = new Set(t.players.filter((p) => !p.dropped).map((p) => p.id));
  const suggestions = roster.filter((p) => !active.has(p.id));

  const submit = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    const clean = name.trim().slice(0, 24);
    if (!clean) return;
    const known = roster.find((p) => p.name.trim().toLocaleLowerCase() === clean.toLocaleLowerCase());
    if (known && active.has(known.id)) {
      setNote(tr('{name} уже играет в этом турнире.', { name: known.name }));
      return;
    }
    const p = ensureRosterPlayer(clean);
    const back = t.players.some((x) => x.id === p.id);
    update((x) => addPlayer(x, p));
    setName('');
    if (back) setNote(tr('{name} снова в турнире.', { name: p.name }));
    else if (started) setNote(tr('{name} в турнире и сыграет со следующего раунда.', { name: p.name }));
    else setNote(tr('{name} получает место за столом.', { name: p.name }));
  };

  return (
    <section className="field">
      <label htmlFor="late-name">{started ? tr('Опоздавший игрок') : tr('Добавить игрока')}</label>
      <form className="add-row" onSubmit={submit}>
        <input
          id="late-name"
          className="input"
          value={name}
          maxLength={24}
          list="late-roster"
          placeholder={tr('Имя игрока')}
          autoComplete="off"
          onChange={(e) => {
            setName(e.target.value);
            setNote('');
          }}
        />
        <datalist id="late-roster">
          {suggestions.map((p) => (
            <option key={p.id} value={p.name} />
          ))}
        </datalist>
        <button type="submit" className="btn ghost" disabled={!name.trim()}>
          {tr('Добавить')}
        </button>
      </form>
      <p className="hint" role="status">
        {note || (started ? tr('Войдёт со следующего раунда с нулём очков.') : '')}
      </p>
    </section>
  );
}

function SharePanel({ t, standings }: { t: Tournament; standings: Standing[] }) {
  const [msg, setMsg] = useState('');
  const say: Record<ShareOutcome, string> = {
    shared: '',
    cancelled: '',
    copied: tr('Итоги скопированы — вставьте их в чат.'),
    saved: tr('Картинка сохранена на устройство.'),
    failed: tr('Не получилось. Попробуйте ещё раз.'),
  };
  return (
    <section className="field">
      <label>{tr('Поделиться итогами')}</label>
      <div className="toolbar">
        <button
          type="button"
          className="btn ghost small grow"
          onClick={async () => setMsg(say[await shareText(t.name, resultsText(t, standings))])}
        >
          {tr('Текстом')}
        </button>
        <button
          type="button"
          className="btn ghost small grow"
          onClick={async () => setMsg(say[await shareImage(t, standings)])}
        >
          {tr('Картинкой')}
        </button>
      </div>
      {msg && (
        <p className="hint" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}

function StandingsTable({
  t,
  standings,
  ctx,
  onDrop,
}: {
  t: Tournament;
  standings: Standing[];
  ctx: Ctx;
  onDrop: (id: string) => void;
}) {
  const draft = t.format === 'draft';
  const canDrop = !t.finished && !t.playoff;
  return (
    <>
      <div className="table-wrap">
        <table className="standings">
          <thead>
            <tr>
              <th>#</th>
              <th className="left">{tr('Игрок')}</th>
              <th>{tr('Очки')}</th>
              <th title={tr('Победы, поражения, ничьи')}>{tr('В-П-Н')}</th>
              <th>OMW</th>
              {draft && <th>GW</th>}
              {draft && <th>OGW</th>}
            </tr>
          </thead>
          <tbody>
            {standings.map((s) => (
              <tr key={s.playerId} className={s.dropped ? 'dropped' : ''}>
                <td className={s.rank === 1 ? 'gold' : 'muted'}>{s.rank}</td>
                <td className="left">
                  <span className="name-cell">
                    <Avatar index={ctx.color(s.playerId)} name={s.name} size={28} />
                    <span className="ellipsis">{s.name}</span>
                  </span>
                </td>
                <td>
                  <strong>{s.points}</strong>
                </td>
                <td>
                  {s.wins}-{s.losses}-{s.draws}
                </td>
                <td>{pct(s.omw)}</td>
                {draft && <td>{pct(s.gw)}</td>}
                {draft && <td>{pct(s.ogw)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        {tr('OMW — средний процент побед соперников')}
        {draft && tr(', GW — процент выигранных игр, OGW — то же у соперников')}.{' '}
        {tr('При равенстве очков места делятся по этим показателям, а при полном равенстве игроки делят место.')}
        {t.playoff && playoffChampion(t) && ' ' + tr('Верх таблицы — по итогам плей-оффа.')}
      </p>
      {canDrop && (
        <section className="field">
          <label>{tr('Дроп игрока')}</label>
          <p className="hint">
            {tr('Игрок уходит из турнира: в следующих раундах его не парят, набранные очки остаются. Передумал — «Вернуть».')}
          </p>
          <div className="drop-list">
            {t.players.map((p) => (
              <div key={p.id} className={`drop-row ${p.dropped ? 'dropped' : ''}`}>
                <Avatar index={ctx.color(p.id)} name={p.name} size={28} />
                <span className="grow ellipsis">{p.name}</span>
                {p.dropped && <span className="muted">{tr('выбыл')}</span>}
                <button
                  type="button"
                  className={`btn small ${p.dropped ? 'ghost' : 'danger'}`}
                  onClick={() => {
                    if (p.dropped || confirm(tr('Дропнуть {name}? В следующих раундах его не будет в парах.', { name: p.name }))) onDrop(p.id);
                  }}
                >
                  {p.dropped ? tr('Вернуть') : tr('Дроп')}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/** После турнира: одна кнопка, чтобы сохранить копию, пока браузер не стёр историю. */
function BackupReminder() {
  const { mode } = useSafety();
  const [saved, setSaved] = useState(false);
  if (mode === 'once') return null;
  return (
    <div className="notice backup-reminder">
      {saved ? (
        <p className="backup-msg ok" role="status">
          {tr('Копия сохранена в загрузки. Храните файл в надёжном месте, например в облаке.')}
        </p>
      ) : (
        <>
          <strong>{tr('Сохраните копию турниров')}</strong>
          <p>{tr('Файл с копией переживёт очистку браузера и пригодится при смене устройства.')}</p>
          <div className="notice-actions">
            <button
              type="button"
              className="btn small primary"
              onClick={() => {
                saveBackupFile(downloadFile);
                setSaved(true);
              }}
            >
              {tr('Сохранить копию в файл')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Winner({ standings, ctx, playoff }: { standings: Standing[]; ctx: Ctx; playoff: boolean }) {
  const [first, second, third] = standings;
  if (!first) return null;
  const shared = second?.rank === 1;
  return (
    <section className="winner">
      <div className="confetti" aria-hidden="true">
        {Array.from({ length: 28 }, (_, i) => (
          <i
            key={i}
            style={{
              left: `${(i * 37) % 100}%`,
              background: ['#f2c14e', '#4aa3df', '#e5604a', '#45b07a', '#9a86c4'][i % 5],
              animationDelay: `${(i % 7) * 0.35}s`,
              animationDuration: `${3 + (i % 5) * 0.6}s`,
            }}
          />
        ))}
      </div>
      <span className="winner-label">{shared ? tr('Делят первое место') : tr('Победитель')}</span>
      {/* Своя «карта» победителя: имя, портрет, строка типа, текст и счёт побед/поражений в углу. */}
      <div className="wcard">
        <h2 className="wcard-bar">{first.name}</h2>
        <div className="wcard-art">
          <Avatar index={ctx.color(first.playerId)} name={first.name} size={92} />
        </div>
        <div className="wcard-bar wcard-type">{tr('Легендарный игрок')} · {shared ? tr('Сочемпион') : tr('Чемпион')}</div>
        <div className="wcard-text">
          <p>
            {playoff && tr('Чемпион плей-оффа · в швейцарке') + ' '}
            {tr('{n} очк.', { n: first.points })} · {first.wins}-{first.losses}-{first.draws}
          </p>
          <p>
            <em>{tr('Стол запомнит эту победу.')}</em>
          </p>
        </div>
        <span className="wcard-pt" aria-label={tr('Побед {w}, поражений {l}', { w: first.wins, l: first.losses })}>
          {first.wins}/{first.losses}
        </span>
      </div>
      {(second || third) && (
        <div className="podium">
          {[second, third].map(
            (s) =>
              s && (
                <div key={s.playerId}>
                  <span className="muted">{tr('{n} место', { n: s.rank })}</span>
                  <span className="name-cell">
                    <Avatar index={ctx.color(s.playerId)} name={s.name} size={28} />
                    <span className="ellipsis">{s.name}</span>
                  </span>
                  <span className="muted">{tr('{n} очк.', { n: s.points })}</span>
                </div>
              ),
          )}
        </div>
      )}
    </section>
  );
}
