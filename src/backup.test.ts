import { describe, expect, it } from 'vitest';
import { backupFileName, parseBackup, parseStored, serializeBackup, type AppState } from './backup';
import { createTournament, setResult, startNextRound } from './engine/tournament';
import { seededRng } from './engine/util';

function sampleState(): AppState {
  const rng = seededRng(7);
  const roster = Array.from({ length: 6 }, (_, i) => ({ id: `p${i + 1}`, name: `Игрок ${i + 1}` }));
  let draft = createTournament({ name: 'Драфт', format: 'draft', players: roster, totalRounds: 3 }, rng);
  draft = startNextRound(draft, rng);
  draft = setResult(draft, 1, 1, { kind: 'duel', wins: [2, 1] });
  let cmd = createTournament({ name: 'Commander', format: 'commander', players: roster.slice(0, 4), totalRounds: 2 }, rng);
  cmd = startNextRound(cmd, rng);
  cmd = setResult(cmd, 1, 1, { kind: 'pod', winnerId: null });
  return { roster, tournaments: [draft, cmd] };
}

describe('резервная копия', () => {
  it('копия сохраняется и читается без потерь', () => {
    const state = sampleState();
    const parsed = parseBackup(serializeBackup(state, 0));
    expect(parsed).toEqual({ ok: true, state });
  });

  it('хранилище читает свои данные и пустой объект', () => {
    const state = sampleState();
    expect(parseStored(JSON.stringify(state))).toEqual(state);
    expect(parseStored('{}')).toEqual({ roster: [], tournaments: [] });
  });

  it('повреждённые данные хранилища не принимаются, а не превращаются в пустые', () => {
    const state = sampleState();
    const json = JSON.stringify(state);
    expect(parseStored(json.slice(0, json.length / 2))).toBeNull();
    expect(parseStored('null')).toBeNull();
    expect(parseStored('[]')).toBeNull();
    const broken = structuredClone(state) as unknown as { tournaments: { rounds: unknown }[] };
    broken.tournaments[1].rounds = 'сломано';
    expect(parseStored(JSON.stringify(broken))).toBeNull();
    const badFormat = structuredClone(state) as unknown as { tournaments: { format: string }[] };
    badFormat.tournaments[0].format = 'sealed';
    expect(parseStored(JSON.stringify(badFormat))).toBeNull();
  });

  it('импорт объясняет, почему файл не подходит', () => {
    const err = (text: string) => {
      const r = parseBackup(text);
      return r.ok ? null : r.error;
    };
    expect(err('не json')).toMatch(/не читается/);
    expect(err(JSON.stringify(sampleState()))).toMatch(/не файл копии/);
    expect(err(JSON.stringify({ app: 'podpair', version: 99, roster: [], tournaments: [] }))).toMatch(/новой версии/);
    expect(err(JSON.stringify({ app: 'podpair', version: 1, roster: [{ id: 1 }], tournaments: [] }))).toMatch(/повреждён/);
  });

  it('имя файла копии содержит дату', () => {
    expect(backupFileName(new Date(2026, 11, 7))).toBe('magicpair-2026-12-07.json');
  });
});
