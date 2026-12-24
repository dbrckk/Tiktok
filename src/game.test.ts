import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Arena, parseEvent } from './game.ts'

test('one vote per spectator, changes of team, and exact cutoff', () => {
  let now = 0
  const arena = new Arena(() => now, 20)
  const vote = (id: string, user: string, text: string) => arena.ingest({ type: 'comment', id, user, text })
  vote('0', 'a', 'orange')
  arena.action('start')
  vote('1', 'a', ' BLUE ')
  vote('2', 'a', 'orange')
  vote('1', 'a', 'blue')
  vote('3', 'b', 'blue')
  vote('4', 'b', 'ordinary chat')
  now = 60_000
  assert.equal(arena.snapshot().overtime, true)
  now += 15000
  vote('5', 'c', 'blue')
  assert.partialDeepStrictEqual(arena.snapshot(), {
    phase: 'finished',
    round: 1,
    online: true,
    effects: true,
    seconds: 0,
    blue: 1,
    orange: 1,
    winner: 'tie',
    series: { blue: 0, orange: 0 },
    champion: null,
  })
  arena.action('start')
  assert.equal(arena.snapshot().round, 2)
  assert.equal(arena.snapshot().orange, 0)
})

test('interrupted feed pauses the clock and reconnect resumes only interrupted play', () => {
  let now = 0
  const arena = new Arena(() => now)
  arena.action('start')
  now = 20_000
  arena.ingest({ type: 'connection', online: false })
  now = 90_000
  assert.equal(arena.snapshot().seconds, 40)
  assert.equal(arena.snapshot().phase, 'paused')
  arena.ingest({ type: 'connection', online: true })
  assert.equal(arena.snapshot().phase, 'running')
  arena.action('pause')
  arena.ingest({ type: 'connection', online: false })
  arena.ingest({ type: 'connection', online: true })
  assert.equal(arena.snapshot().phase, 'paused')
})

test('only final gifts trigger one effect and gifts do not score', () => {
  const arena = new Arena()
  const gift = { type: 'gift', id: 'series', team: 'blue', final: false } as const
  arena.action('start')
  assert.equal(arena.ingest(gift), undefined)
  assert.equal(arena.ingest({ ...gift, final: true }), 'blue')
  assert.equal(arena.ingest({ ...gift, final: true }), undefined)
  arena.action('effects')
  assert.equal(arena.ingest({ ...gift, id: 'later', final: true }), undefined)
  assert.equal(arena.snapshot().blue, 0)
  assert.equal(parseEvent({ ...gift, final: 'yes' }), undefined)
})

test('series credits each decisive round once and closes at three victories', () => {
  let now = 0
  const arena = new Arena(() => now)
  for (const round of [1, 2, 3]) {
    arena.action('start')
    arena.ingest({ type: 'comment', id: String(round), user: 'a', text: 'blue' })
    now += 60_000
    assert.equal(arena.snapshot().winner, 'blue')
    assert.equal(arena.snapshot().series.blue, round)
    arena.tick()
    assert.equal(arena.snapshot().series.blue, round)
  }
  arena.action('start')
  arena.action('reset')
  assert.equal(arena.snapshot().champion, 'blue')
  assert.equal(arena.snapshot().phase, 'finished')
  arena.action('new-series')
  assert.deepEqual(arena.snapshot().series, { blue: 0, orange: 0 })
  assert.equal(arena.snapshot().champion, null)
  assert.equal(arena.snapshot().round, 1)
  assert.equal(arena.snapshot().phase, 'idle')
})

test('interruption and current-round reset preserve series score and round number', () => {
  let now = 0
  const arena = new Arena(() => now)
  arena.action('start')
  arena.ingest({ type: 'comment', id: '1', user: 'a', text: 'orange' })
  now = 60_000
  arena.action('start')
  arena.ingest({ type: 'comment', id: '2', user: 'a', text: 'blue' })
  now = 80_000
  arena.ingest({ type: 'connection', online: false })
  now = 180_000
  assert.deepEqual(arena.snapshot().series, { blue: 0, orange: 1 })
  assert.equal(arena.snapshot().phase, 'paused')
  arena.action('reset')
  arena.ingest({ type: 'connection', online: true })
  assert.deepEqual(arena.snapshot().series, { blue: 0, orange: 1 })
  assert.equal(arena.snapshot().round, 2)
  assert.equal(arena.snapshot().blue, 0)
  assert.equal(arena.snapshot().phase, 'idle')
})

test('team commands obey cooldown, shield, healing cap and gift deduplication', () => {
  let now = 0
  const arena = new Arena(() => now)
  arena.giftCombat = true
  arena.action('start')
  let id = 0
  function send(user: string, text: string) {
    arena.ingest({ type: 'comment', id: String(++id), user, text })
  }
  send('a', 'blue')
  send('a', 'attack')
  send('a', 'attack')
  assert.equal(arena.snapshot().hp.orange, 982)
  send('b', 'orange')
  send('b', 'heal')
  send('c', 'orange')
  send('c', 'heal')
  assert.equal(arena.snapshot().hp.orange, 1000)
  send('d', 'orange')
  send('d', 'shield')
  now = 1000
  assert.equal(arena.snapshot().hp.orange, 1000)
  now = 5000
  const gift = { type: 'gift', id: 'one', team: 'blue', giftId: 'large', final: true } as const
  const hp = arena.snapshot().hp.orange
  arena.ingest(gift)
  arena.ingest(gift)
  arena.ingest({ ...gift, id: 'two' })
  assert.equal(arena.snapshot().hp.orange, hp - 100)
  assert.equal(arena.snapshot().totals.gifts, 2)
})

test('knockout immediately closes the fight and awards exactly one win', () => {
  const arena = new Arena(() => 0)
  arena.action('start')
  for (let i = 0; i < 60; i++) {
    const user = String(i)
    arena.ingest({ type: 'comment', id: 'join' + i, user, text: 'orange' })
    arena.ingest({ type: 'comment', id: 'hit' + i, user, text: 'attack' })
  }
  assert.equal(arena.snapshot().hp.blue, 0)
  assert.equal(arena.snapshot().winner, 'orange')
  assert.equal(arena.snapshot().series.orange, 1)
  assert.equal(arena.snapshot().totals.battles, 1)
})

test('automatic phases freeze when offline and emergency stop cancels restart', () => {
  let now = 0
  const arena = new Arena(() => now)
  arena.action('auto')
  now = 10000
  assert.equal(arena.snapshot().phase, 'countdown')
  arena.ingest({ type: 'connection', online: false })
  now += 90000
  arena.ingest({ type: 'connection', online: true })
  assert.equal(arena.snapshot().seconds, 3)
  now += 3000
  assert.equal(arena.snapshot().phase, 'running')
  now += 60000
  assert.equal(arena.snapshot().phase, 'finished')
  now += 5000
  assert.equal(arena.snapshot().phase, 'waiting')
  arena.action('stop')
  now += 90000
  assert.equal(arena.snapshot().phase, 'idle')
})

test('two hours of simulated time cycle through multiple champions with bounded feeds', () => {
  let now = 0
  const arena = new Arena(() => now)
  let champions = 0
  arena.onBattle = (result) => {
    if (result.champion) champions++
  }
  arena.action('auto')
  for (; now < 7200000; now += 200) {
    arena.tick()
    if (now % 1000 === 0) {
      arena.ingest({ type: 'comment', user: 'Bot', id: String(now), text: 'blue' })
      arena.ingest({ type: 'comment', user: 'Bot', id: 'move' + now, text: 'attack' })
      arena.ingest({ type: 'like', user: 'Bot', id: 'like' + now })
    }
  }
  const state = arena.snapshot()
  assert.ok(state.totals.battles >= 90)
  assert.ok(champions >= 29)
  assert.equal(state.recent.length, 5)
  assert.equal(state.leaders.length, 1)
})

test('energy belongs to the team, an ultimate spends it once, and cooldowns survive recovery', () => {
  let now = 0
  const arena = new Arena(() => now)
  arena.action('start')
  for (let i = 0; i < 5; i++) {
    const user = String(i)
    arena.ingest({ type: 'comment', user, id: 'join' + i, text: 'blue' })
    arena.ingest({ type: 'comment', user, id: 'move' + i, text: i === 4 ? 'ultimate' : 'charge' })
  }
  assert.equal(arena.snapshot().hp.orange, 900)
  assert.equal(arena.snapshot().energy.blue, 0)
  const recovered = new Arena(() => now)
  recovered.restore(JSON.parse(JSON.stringify(arena.checkpoint())))
  now += 60000
  assert.equal(recovered.snapshot().phase, 'paused')
  recovered.action('start')
  recovered.ingest({ type: 'comment', id: 'tooSoon', user: '0', text: 'attack' })
  assert.equal(recovered.snapshot().hp.orange, 900)
  assert.match(recovered.snapshot().recent[0], /ready in 5s/)
})

test('10,000 mixed events preserve order within bounded queues and flag duplicates', () => {
  const arena = new Arena(() => 0)
  arena.action('start')
  for (let i = 0; i < 5000; i++) {
    const user = String(i)
    arena.ingest({ type: 'comment', id: 'join' + i, user, text: 'orange' })
    arena.ingest({ type: 'comment', id: 'act' + i, user, text: 'charge' })
  }
  arena.ingest({ type: 'comment', id: 'act1', user: '1', text: 'charge' })
  const result = arena.snapshot()
  assert.equal(result.orange, 5000)
  assert.equal(arena.duplicates, 1)
  assert.equal(result.totals.comments, 10000)
  assert.equal(result.notices.length, 32)
  assert.equal(result.hits.length, 32)
  assert.ok(result.hits.every((hit, i) => i === 0 || result.hits[i - 1].id < hit.id))
})

test('seeded hazard warning, activation and 24 hours of accelerated continuous play', () => {
  let time = 0
  const arena = new Arena(() => time, 56)
  arena.action('auto')
  time = 40000
  const warning = arena.snapshot().warning
  assert.ok(warning)
  time += 3000
  assert.equal(arena.snapshot().arenaEvent, warning)
  for (; time < 86400000; time += 1000) arena.tick()
  const state = arena.snapshot()
  assert.ok(state.totals.battles > 950)
  assert.ok(state.rotation > 100)
  assert.ok(state.series.blue <= 3 && state.series.orange <= 3)
})
