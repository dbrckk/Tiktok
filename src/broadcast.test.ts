import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Arena } from './game.ts'
import { providerEvent } from './provider.ts'
import { history } from './history.ts'

test('the adapter accepts only complete streaks once, even with multiple message IDs', () => {
  const game = new Arena(() => 0)
  game.action('start')
  let lag = -1
  const send = (repeatEnd: boolean, msgId: string) => {
    const event = providerEvent(
      {
        event: 'gift',
        sentAt: Date.now(),
        data: {
          msgId,
          team: 'orange',
          uniqueId: 'Alex',
          giftId: 42,
          giftType: 1,
          groupId: 'series1',
          repeatCount: 8,
          repeatEnd,
        },
      },
      'envelope',
      (ms) => (lag = ms),
    )
    assert.ok(event)
    game.ingest(event)
  }
  send(false, 'one')
  assert.equal(game.giftSequence, 0)
  send(true, 'two')
  send(true, 'three')
  assert.equal(game.giftSequence, 1)
  assert.equal(game.snapshot().totals.gifts, 8)
  assert.ok(lag >= 0)
})

test('co-op commands switch sides, boss health and duration survive recovery', () => {
  const game = new Arena(() => 0)
  game.configure({ ...game.options, format: 1 })
  game.action('start')
  game.ingest({ type: 'comment', id: '1', user: 'Nova', text: 'orange' })
  const replay = new Arena(() => 0)
  replay.restore(game.checkpoint())
  assert.partialDeepStrictEqual(replay.snapshot(), {
    orange: 0,
    blue: 1,
    seconds: 90,
    format: 1,
    maxHP: { orange: 5000 },
    pair: [0, 4],
  })
})

test('30 days of rotation with 1,000,000 events, automatic breaks and tournament finals', () => {
  let now = 0
  const game = new Arena(() => now)
  game.configure({ ...game.options, rotate: true, breakEvery: 6, breakSeconds: 5 })
  const modes = new Set<number>()
  let breaks = 0,
    finals = 0
  let winners: number[] = []
  game.onBattle = (b) => {
    const { format, pair } = game.matchInfo()
    modes.add(format)
    if (format === 3 && b.winner !== 'tie') {
      if (b.champion) {
        assert.deepEqual(pair, winners)
        winners = []
        finals++
      } else winners.push(pair[b.winner === 'blue' ? 0 : 1])
    }
  }
  game.action('auto')
  for (let i = 0; i < 2592000; i++) {
    now += 1000
    game.tick()
    if (i < 1000000) {
      const id = String(i),
        user = 'Pilot' + (i % 50000)
      game.ingest(
        i % 10 === 0
          ? { type: 'gift', user, id, final: true, team: 'blue' }
          : i % 3
            ? { type: 'comment', id, user, text: 'blue' }
            : { type: 'like', user, id },
      )
    }
    if (i % 5 === 0 && game.snapshot().breakSeconds) breaks++
  }
  assert.equal(modes.size, 4)
  assert.ok(breaks && finals)
  const { comments, likes, gifts, battles } = game.snapshot().totals
  assert.equal(comments + likes + gifts, 1000000)
  assert.ok(battles > 5000)
})

test('explicit broadcasts retain returning players and payout imports roll back as a batch', () => {
  const game = new Arena(() => 0)
  const archive = history(game, 'live', ':memory:')
  try {
    for (const id of ['a', 'b']) {
      archive.start()
      game.action('start')
      game.ingest({ type: 'comment', user: 'Alex', text: 'blue', id })
      archive.end()
    }
    const { session, community, sessions } = archive.report()
    assert.equal(sessions.length, 2)
    assert.equal(community[0].score, 2)
    assert.equal(
      archive.importPayouts([
        { id: session, cents: 100 },
        { id: 'missing', cents: 200 },
      ]),
      false,
    )
    assert.ok(archive.report().sessions.every((s) => s.payout === null))
    assert.ok(archive.importPayouts([{ id: session, cents: 100 }]))
  } finally {
    archive.close()
  }
})

test('visual-only legendary gifts transform the fighter without dealing damage', () => {
  const game = new Arena(() => 0)
  game.giftCombat = false
  game.action('start')
  game.ingest({ type: 'gift', team: 'blue', id: '1', giftId: 'legendary', final: true })
  const scene = game.snapshot()
  assert.equal(scene.hit?.move, 'legendary')
  assert.deepEqual(scene.hp, { blue: 1000, orange: 1000 })
  game.ingest({ type: 'gift', team: 'orange', id: '2', giftId: 'large', final: true })
  assert.deepEqual(game.snapshot().hp, scene.hp)
})

test('only accepted free moves build the shared surge and recovery preserves the countdown', () => {
  let now = 0
  const arena = new Arena(() => now)
  arena.action('start')
  const chat = (user: string, text: string, id = user + text) =>
    arena.ingest({ type: 'comment', user, text, id })
  chat('Guest', 'attack')
  assert.equal(arena.commandResult, 'rejected')
  for (let i = 0; i < 100; i++) {
    const name = 'pilot' + i
    chat(name, 'orange')
    chat(name, 'shield')
  }
  assert.equal(arena.snapshot().boostSeconds, 5)
  assert.equal(arena.snapshot().crowd, 0)
  chat('pilot0', 'attack')
  assert.equal(arena.commandResult, 'rejected')
  arena.ingest({ type: 'gift', team: 'blue', id: 'paid', final: true, quantity: 100 })
  assert.equal(arena.snapshot().crowd, 0)
  now += 1000
  const restored = new Arena(() => now)
  restored.restore(arena.checkpoint())
  now += 6000
  assert.equal(restored.snapshot().boostSeconds, 4)
  restored.action('start')
  now += 4000
  assert.equal(restored.snapshot().boostSeconds, 0)
})

test('third-round challenges cycle through teamwork, survival and damage', () => {
  let now = 0
  const arena = new Arena(() => now)
  arena.action('auto')
  const seen = new Set<string>()
  for (let i = 0; i < 1000; i++) {
    now += 1000
    const frame = arena.snapshot()
    if (frame.challenge) {
      assert.equal((frame.arenaIndex + 1) % 3, 0)
      seen.add(frame.challenge.name)
    }
  }
  assert.deepEqual([...seen], ['Team up', 'Stay alive', 'Deal damage'])
})
