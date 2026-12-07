import { useEffect, useRef, useState } from 'react';
import { computeStandings, type Standing } from '../engine/standings';
import {
  enoughPlayers,
  reshuffleSeating,
  setFinished,
  setResult,
  startNextRound,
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
import { MIN_PLAYERS, ROUND_MINUTES_RANGE, type Player, type Result, type Table, type Tournament } from '../engine/types';
import { updateTournament, useAppState } from '../store';
import {
  alarm,
  Avatar,
  durationLabel,
  FORMAT_LABEL,
  pct,
  playersLabel,
  Segmented,
  Stepper,
  TopBar,
  useNow,
  useWakeLock,
} from '../ui';

type Tab = 'seating' | 'rounds' | 'standings';

interface Ctx {
  player: (id: string) => Player;
  color: (id: string) => number;
}

export function TournamentView({ id }: { id: string }) {
  const { tournaments } = useAppState();
  const t = tournaments.find((x) => x.id === id);
  const [tab, setTab] = useState<Tab | null>(null);
  const [roundSel, setRoundSel] = useState<number | null>(null);

  if (!t) {
    return (
      <div className="page">
        <TopBar title="Турнир не найден" />
        <p className="empty">Возможно, он был удалён или создан на другом устройстве.</p>
      </div>
    );
  }

  const byId = new Map(t.players.map((p) => [p.id, p]));
  const colorOf = new Map(t.players.map((p, i) => [p.id, i]));
  const ctx: Ctx = { player: (pid) => byId.get(pid)!, color: (pid) => colorOf.get(pid) ?? 0 };
  const update = (fn: (x: Tournament) => Tournament) => updateTournament(id, fn);

  const started = t.rounds.length > 0;
  const last = t.rounds.at(-1);
  const round = t.rounds.find((r) => r.number === (roundSel ?? last?.number));
  const pending = last ? last.tables.filter((tb) => !tb.result).length : 0;
  const editable = !t.finished && !!round && round === last;
  const standings = computeStandings(t);
  const activeTab = tab ?? (started ? 'rounds' : 'seating');

  const tabs: { value: Tab; label: string }[] = [];
  if (started) tabs.push({ value: 'rounds', label: 'Раунды' }, { value: 'standings', label: 'Таблица' });
  if (t.format === 'draft') tabs.push({ value: 'seating', label: 'Рассадка' });

  const nextRound = () => {
    // Раунд 1 начинается — значит, драфт закончился: останавливаем его секундомер.
    update((x) => startNextRound(x.rounds.length === 0 ? stopDraftClock(x, Date.now()) : x));
    setRoundSel(null);
    setTab('rounds');
  };

  const finish = () => {
    update((x) => setFinished(x, true));
    setTab('standings');
    window.scrollTo(0, 0);
  };
  const tooFew = !enoughPlayers(t);

  let cta;
  if (t.finished) {
    cta = (
      <button className="btn ghost big" type="button" onClick={() => update((x) => setFinished(x, false))}>
        Исправить результаты
      </button>
    );
  } else if (tooFew && (!started || (pending === 0 && t.rounds.length < t.totalRounds))) {
    cta = started ? (
      <button className="btn primary big" type="button" onClick={finish}>
        Завершить турнир
      </button>
    ) : (
      <button className="btn primary big" type="button" disabled>
        Мало игроков для раунда
      </button>
    );
  } else if (!started) {
    cta = (
      <button className="btn primary big" type="button" onClick={nextRound}>
        Начать раунд 1
      </button>
    );
  } else if (pending > 0) {
    cta = (
      <button className="btn primary big" type="button" disabled>
        Ждём результаты: {pending}
      </button>
    );
  } else if (t.rounds.length < t.totalRounds) {
    cta = (
      <button className="btn primary big" type="button" onClick={nextRound}>
        Раунд {t.rounds.length + 1} →
      </button>
    );
  } else {
    cta = (
      <button className="btn primary big" type="button" onClick={finish}>
        Завершить турнир
      </button>
    );
  }

  return (
    <div className="page with-cta">
      <TopBar
        title={t.name}
        sub={
          <>
            <span className={`badge ${t.format}`}>{FORMAT_LABEL[t.format]}</span> {playersLabel(t.players.length)} ·{' '}
            {t.totalRounds} р.
          </>
        }
      />

      {t.finished && <Winner standings={standings} ctx={ctx} />}

      {tabs.length > 1 && <Segmented value={activeTab} options={tabs} onChange={setTab} />}

      {activeTab === 'seating' && (
        <>
          <DraftClock t={t} update={update} />
          <Seating t={t} ctx={ctx} />
          {!started && (
            <button className="btn ghost" type="button" onClick={() => update((x) => reshuffleSeating(x))}>
              Перемешать места
            </button>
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
                  onClick={() => setRoundSel(r.number)}
                >
                  Раунд {r.number}
                </button>
              ))}
            </div>
          )}
          {t.rounds.length === 1 && <h2>Раунд 1</h2>}

          {editable && <RoundClock key={round.number} t={t} update={update} />}

          <div className="tables">
            {round.tables.map((tb) => {
              const onResult = (res: Result | null) => update((x) => setResult(x, round.number, tb.number, res));
              const key = `${round.number}-${tb.number}`;
              if (tb.playerIds.length === 1) return <ByeTable key={key} table={tb} ctx={ctx} />;
              return t.format === 'draft' ? (
                <DuelTable key={key} table={tb} ctx={ctx} editable={editable} onResult={onResult} />
              ) : (
                <PodTable key={key} table={tb} ctx={ctx} editable={editable} onResult={onResult} />
              );
            })}
          </div>

          {!editable && !t.finished && <p className="hint center">Прошлые раунды закрыты для правок.</p>}
          {editable && (t.format === 'draft' || round.number > 1) && (
            <button
              className="btn text"
              type="button"
              onClick={() => {
                if (confirm(`Отменить раунд ${round.number}? Паринги и результаты этого раунда будут удалены.`)) {
                  update(undoLastRound);
                  setRoundSel(null);
                  setTab(null);
                }
              }}
            >
              Отменить раунд {round.number}
            </button>
          )}
        </>
      )}

      {activeTab === 'standings' && (
        <StandingsTable t={t} standings={standings} ctx={ctx} onDrop={(pid) => update((x) => toggleDrop(x, pid))} />
      )}

      {tooFew && !t.finished && (
        <p className="hint center">
          Для следующего раунда нужно минимум {MIN_PLAYERS[t.format]} активных игрока — верните кого-нибудь из дропа
          или завершите турнир.
        </p>
      )}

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
    return elapsed > 0 ? <p className="hint center">Драфт длился {durationLabel(elapsed)}.</p> : null;
  }

  return (
    <section className={`card clock ${running ? 'running' : ''}`} aria-label="Время драфта">
      <div className="clock-head">
        <span>Время драфта</span>
        {running && <span className="clock-dot" aria-hidden="true" />}
      </div>
      <div className="clock-digits" role="timer">
        {formatClock(elapsed)}
      </div>
      <div className="clock-actions">
        {running ? (
          <button type="button" className="btn ghost" onClick={() => update((x) => stopDraftClock(x, Date.now()))}>
            Пауза
          </button>
        ) : (
          <button type="button" className="btn ghost" onClick={() => update((x) => startDraftClock(x, Date.now()))}>
            {elapsed > 0 ? 'Продолжить' : 'Засечь время драфта'}
          </button>
        )}
        {elapsed > 0 && (
          <button
            type="button"
            className="btn text"
            onClick={() => {
              if (confirm('Сбросить время драфта?')) update(resetDraftClock);
            }}
          >
            Сброс
          </button>
        )}
      </div>
      <p className="hint center">Секундомер остановится сам, когда вы начнёте раунд 1.</p>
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

  // Сигнал — только в момент, когда время кончилось у нас на глазах, а не при каждом открытии экрана.
  const prev = useRef(left);
  useEffect(() => {
    if (running && prev.current > 0 && left <= 0) alarm();
    prev.current = left;
  }, [left, running]);

  return (
    <section className={`card clock ${running ? 'running' : ''} ${over ? 'over' : ''}`} aria-label="Время раунда">
      <div className="clock-head">
        <span>{over ? 'Время вышло' : `Время раунда ${t.rounds.length}`}</span>
        {timer && !running && <span className="muted">Пауза</span>}
      </div>
      <div className="clock-digits" role="timer" aria-live="off">
        {formatClock(left, true)}
      </div>
      {over && <p className="hint center">Дополнительное время: доигрывается текущий ход.</p>}

      {!timer ? (
        <div className="clock-actions">
          <Stepper
            label="Длительность раунда, минут"
            value={roundMinutes(t)}
            min={ROUND_MINUTES_RANGE.min}
            max={ROUND_MINUTES_RANGE.max}
            step={ROUND_MINUTES_RANGE.step}
            suffix="мин"
            onChange={(v) => update((x) => setRoundMinutes(x, v))}
          />
          <button type="button" className="btn primary" onClick={() => update((x) => startRoundTimer(x, Date.now()))}>
            Старт
          </button>
        </div>
      ) : (
        <div className="clock-actions">
          {running ? (
            <button type="button" className="btn ghost" onClick={() => update((x) => pauseRoundTimer(x, Date.now()))}>
              Пауза
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={() => update((x) => startRoundTimer(x, Date.now()))}>
              Продолжить
            </button>
          )}
          <button type="button" className="btn ghost small" onClick={() => update((x) => adjustRoundTimer(x, -1))}>
            −1 мин
          </button>
          <button type="button" className="btn ghost small" onClick={() => update((x) => adjustRoundTimer(x, 1))}>
            +1 мин
          </button>
          <button
            type="button"
            className="btn text"
            onClick={() => {
              if (confirm('Сбросить таймер раунда?')) update(resetRoundTimer);
            }}
          >
            Сброс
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
          <span>Драфт-стол</span>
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
        Места идут по часовой стрелке. В раунде 1 каждый играет с сидящим напротив — нажмите на игрока, чтобы увидеть
        его соперника.
        {n % 2 === 1 && ' Игрок на последнем месте в первом раунде отдыхает (бай).'}
      </p>
    </>
  );
}

function DuelTable({
  table,
  ctx,
  editable,
  onResult,
}: {
  table: Table;
  ctx: Ctx;
  editable: boolean;
  onResult: (r: Result | null) => void;
}) {
  const [score, setScore] = useState<(number | null)[]>(
    table.result?.kind === 'duel' ? [...table.result.wins] : [null, null],
  );

  // Актуальный счёт держим в ref: два быстрых нажатия подряд не должны затирать друг друга.
  const latest = useRef(score);

  const pick = (side: number, value: number) => {
    const next = [...latest.current];
    next[side] = next[side] === value ? null : value;
    // Матч до двух побед: 2–2 невозможен, поэтому сбрасываем счёт соперника.
    if (next[0] === 2 && next[1] === 2) next[1 - side] = null;
    latest.current = next;
    setScore(next);
    const [a, b] = next;
    onResult(a !== null && b !== null ? { kind: 'duel', wins: [a, b] } : null);
  };

  const done = score[0] !== null && score[1] !== null;
  return (
    <div className={`card table-card ${done ? 'done' : ''}`}>
      <div className="table-head">
        <span>Стол {table.number}</span>
        {done && <span className="muted">{score[0] === score[1] ? 'Ничья' : 'Сыграно'}</span>}
      </div>
      {table.playerIds.map((pid, side) => {
        const p = ctx.player(pid);
        const won = done && score[side]! > score[1 - side]!;
        return (
          <div className={`duel-row ${won ? 'won' : ''}`} key={pid}>
            <Avatar index={ctx.color(pid)} name={p.name} />
            <span className="grow ellipsis">{p.name}</span>
            <div className="score" role="group" aria-label={`Выигранные игры: ${p.name}`}>
              {[0, 1, 2].map((v) => (
                <button
                  key={v}
                  type="button"
                  className={score[side] === v ? 'on' : ''}
                  disabled={!editable}
                  onClick={() => pick(side, v)}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PodTable({
  table,
  ctx,
  editable,
  onResult,
}: {
  table: Table;
  ctx: Ctx;
  editable: boolean;
  onResult: (r: Result | null) => void;
}) {
  const res = table.result?.kind === 'pod' ? table.result : null;
  const winner = res?.winnerId ?? null;
  const draw = !!res && res.winnerId === null;

  return (
    <div className={`card table-card ${res ? 'done' : ''}`}>
      <div className="table-head">
        <span>Стол {table.number}</span>
        <span className="muted">{res ? (draw ? 'Ничья' : 'Сыграно') : 'Выберите победителя'}</span>
      </div>
      {table.playerIds.map((pid, i) => {
        const p = ctx.player(pid);
        return (
          <button
            key={pid}
            type="button"
            className={`pod-row ${winner === pid ? 'won' : ''}`}
            disabled={!editable}
            aria-pressed={winner === pid}
            onClick={() => onResult(winner === pid ? null : { kind: 'pod', winnerId: pid })}
          >
            <span className="turn" title="Порядок хода">
              {i + 1}
            </span>
            <Avatar index={ctx.color(pid)} name={p.name} />
            <span className="grow ellipsis">{p.name}</span>
            {winner === pid && <span className="crown">Победа</span>}
          </button>
        );
      })}
      <button
        type="button"
        className={`btn ghost small ${draw ? 'on' : ''}`}
        disabled={!editable}
        aria-pressed={draw}
        onClick={() => onResult(draw ? null : { kind: 'pod', winnerId: null })}
      >
        Ничья
      </button>
    </div>
  );
}

function ByeTable({ table, ctx }: { table: Table; ctx: Ctx }) {
  const p = ctx.player(table.playerIds[0]);
  return (
    <div className="card table-card done">
      <div className="table-head">
        <span>Бай</span>
        <span className="muted">Победа без игры</span>
      </div>
      <div className="duel-row">
        <Avatar index={ctx.color(p.id)} name={p.name} />
        <span className="grow ellipsis">{p.name}</span>
      </div>
    </div>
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
  return (
    <>
      <div className="table-wrap">
        <table className="standings">
          <thead>
            <tr>
              <th>#</th>
              <th className="left">Игрок</th>
              <th>Очки</th>
              <th title="Победы, поражения, ничьи">В-П-Н</th>
              <th>OMW</th>
              {draft && <th>GW</th>}
              {draft && <th>OGW</th>}
              {!t.finished && <th />}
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
                {!t.finished && (
                  <td>
                    <button type="button" className="btn text small" onClick={() => onDrop(s.playerId)}>
                      {s.dropped ? 'Вернуть' : 'Дроп'}
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        OMW — средний процент побед соперников{draft && ', GW — процент выигранных игр, OGW — то же у соперников'}. При
        равенстве очков места делятся по этим показателям. «Дроп» убирает игрока из следующих раундов.
      </p>
    </>
  );
}

function Winner({ standings, ctx }: { standings: Standing[]; ctx: Ctx }) {
  const [first, second, third] = standings;
  if (!first) return null;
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
      <span className="winner-label">Победитель</span>
      <Avatar index={ctx.color(first.playerId)} name={first.name} size={84} />
      <h2>{first.name}</h2>
      <p>
        {first.points} очк. · {first.wins}-{first.losses}-{first.draws}
      </p>
      {(second || third) && (
        <div className="podium">
          {[second, third].map(
            (s, i) =>
              s && (
                <div key={s.playerId}>
                  <span className="muted">{i + 2} место</span>
                  <span className="name-cell">
                    <Avatar index={ctx.color(s.playerId)} name={s.name} size={28} />
                    <span className="ellipsis">{s.name}</span>
                  </span>
                  <span className="muted">{s.points} очк.</span>
                </div>
              ),
          )}
        </div>
      )}
    </section>
  );
}
