import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'

test(
  'HTTP bridge requires health and auth, scene gets one visual gift and reports latency',
  { timeout: 15000 },
  async (t) => {
    const child = spawn(process.execPath, ['src/server.ts'], {
      env: {
        NODE_ENV: 'production',
        ARENA_DB: ':memory:',
        PORT: '0',
        OPERATOR_TOKEN: 'operator',
        LIVE_INGEST_TOKEN: 'ingest',
        LIVE_PROVIDER: 'envelope',
      },
    })
    t.after(() => child.kill())
    const [line] = await once(child.stdout, 'data')
    const base = String(line).trim().split(' ').at(-1)!
    const post = (path: string, token: string, body: unknown) =>
      fetch(base + '/api/' + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    const gift = {
      event: 'gift',
      sentAt: Date.now(),
      data: { giftId: 'legendary', uniqueId: 'Nova', msgId: 'evt1', team: 'blue' },
    }
    assert.equal((await post('live', 'invalid', gift)).status, 401)
    assert.equal((await post('live', 'ingest', gift)).status, 503)
    assert.ok((await post('live', 'ingest', { type: 'connection', online: true })).ok)
    assert.ok((await post('action', 'operator', { action: 'start' })).ok)
    const scene = new WebSocket(base.replace('http:', 'ws:') + '/events?scene')
    t.after(() => scene.terminate())
    let count = 0
    scene.on('message', (buffer) => {
      const { gift } = JSON.parse(buffer.toString())
      if (gift) {
        count++
        scene.send(String(gift.id))
      }
    })
    await once(scene, 'open')
    for (let i = 0; i < 2; i++) {
      const response = await post('live', 'ingest', gift)
      assert.equal((await response.json()).state.giftCombat, false)
    }
    const report = async () =>
      (await fetch(base + '/api/report', { headers: { Authorization: 'Bearer operator' } })).json()
    for (let attempt = 0; attempt < 30 && !(await report()).diagnostics.giftsShown; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 20))
    const result = await report()
    assert.equal(count, 1)
    assert.equal(result.diagnostics.giftsShown, 1)
    assert.equal(result.diagnostics.duplicates, 1)
    assert.equal(result.sessions[0].gifts, 1)
    assert.equal(result.effects[0].move, 'visual')
    assert.equal(result.sessions[0].presented, 1)
    assert.equal(result.diagnostics.rendering, false)
    const chat = (msgId: string, comment: string) =>
      post('live', 'ingest', { event: 'chat', data: { uniqueId: 'Nova', msgId, comment } })
    await chat('1', 'attack')
    assert.equal((await report()).diagnostics.command, false)
    await chat('2', 'blue')
    await chat('3', 'attack')
    const after = await report()
    assert.equal(after.diagnostics.joined, true)
    assert.equal(after.diagnostics.command, true)
    assert.equal(after.diagnostics.rejected, 1)
    await post('live', 'ingest', { type: 'connection', online: false })
    assert.equal((await report()).diagnostics.command, false)
  },
)
