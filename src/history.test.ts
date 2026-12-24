import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Arena } from './game.ts'
import { history } from './history.ts'

test('migration preserves old results and gift IDs, and new sessions recover without replaying gifts', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'robot-arena-'))
  const file = join(directory, 'arena.sqlite')
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const legacy = new DatabaseSync(file)
  legacy.exec(`
    CREATE TABLE gifts(id TEXT PRIMARY KEY, time INTEGER);
    INSERT INTO gifts VALUES('old',0);
    CREATE TABLE battles(session TEXT, mode TEXT, time INTEGER, round INTEGER, winner TEXT, blue INTEGER, orange INTEGER, champion TEXT);
    INSERT INTO battles VALUES('original','live',0,1,'blue',300,0,NULL);
  `)
  legacy.close()

  const arena = new Arena(() => 0)
  const archive = history(arena, 'live', file)
  arena.giftCombat = true
  const gift = {
    type: 'gift',
    id: 'old',
    team: 'blue',
    final: true,
    quantity: 3,
    user: 'Nova',
    value: 42,
  } as const
  arena.action('start')
  arena.ingest(gift)
  assert.equal(arena.snapshot().hp.orange, 1000)
  arena.ingest({ ...gift, id: 'first' })
  arena.ingest({ ...gift, id: 'second' })
  const result = archive.report()
  assert.equal(result.history[0].session, 'original')
  assert.equal(result.sessions[0].gifts, 6)
  assert.equal(result.sessions[0].providerValue, 84)
  assert.equal(result.sessions[0].supporters, 1)
  assert.equal(result.effects.find((row) => row.move === 'visual')?.count, 1)
  assert.equal(archive.payout(result.session, 1450), true)
  archive.close()

  const restored = new Arena(() => 10000)
  const next = history(restored, 'live', file)
  assert.equal(restored.snapshot().phase, 'paused')
  restored.action('start')
  restored.ingest({ ...gift, id: 'first' })
  assert.equal(restored.snapshot().hp.orange, 955)
  assert.equal(restored.duplicates, 1)
  assert.equal(next.report().sessions.find((row) => row.id === result.session)?.payout, 1450)
  next.close()
})

test('V5 upgrade retains payouts, counts streaks separately from units and expires from session start', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'arena-upgrade-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'old.sqlite')
  const old = new DatabaseSync(file)
  old.exec(
    "CREATE TABLE sessions(id TEXT PRIMARY KEY,mode TEXT,started INTEGER,updated INTEGER,payout INTEGER,seconds REAL DEFAULT 0); INSERT INTO sessions VALUES('prior','live',unixepoch()*1000,unixepoch()*1000,246,10); PRAGMA user_version=5",
  )
  old.close()
  const arena = new Arena(() => 0)
  const store = history(arena, 'live', file)
  assert.equal(store.report().sessions[0].payout, 246)
  store.settings({ ...arena.options, sessionMinutes: 1 })
  store.start()
  arena.action('start')
  const id = store.id
  arena.giftCombat = true
  const gift = { type: 'gift', id: 'one', team: 'blue', quantity: 7, final: true } as const
  arena.ingest(gift)
  arena.ingest(gift)
  store.acknowledge(id)
  const row = store.report().sessions.find((s) => s.id === id)!
  assert.partialDeepStrictEqual({ ...row }, { giftEvents: 1, presented: 1, gifts: 7, combatActivations: 1 })
  assert.equal(store.expired(Number(row.started) + 59999), false)
  assert.equal(store.expired(Number(row.started) + 60000), true)
  store.close()
  const db = new DatabaseSync(file)
  assert.equal(db.prepare('pragma user_version').get()?.user_version, 6)
  db.close()
})
