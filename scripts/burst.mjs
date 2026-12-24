import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
const child = spawn(process.execPath, ['src/server.ts'], {
  env: {
    NODE_ENV: 'production',
    ARENA_DB: ':memory:',
    PORT: '0',
    LIVE_INGEST_TOKEN: 'test',
    OPERATOR_TOKEN: 'op',
  },
})
let browser
try {
  const [line] = await once(child.stdout, 'data')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
  const base = String(line).trim().split(' ').at(-1)
  const scene = await browser.newPage({ viewport: { width: 1080, height: 1920 } })
  await scene.goto(base + '/scene')
  await scene.locator('canvas').waitFor()
  const post = async (body, action = false) => {
    const res = await fetch(base + '/api/' + (action ? 'action' : 'live'), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + (action ? 'op' : 'test'), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw Error(String(res.status))
    await res.arrayBuffer()
  }
  await post({ type: 'connection', online: true })
  await post({ action: 'start' }, true)
  for (let i = 0; i < 1000; i++) {
    const start = Date.now()
    if (i % 30 === 0) await post({ type: 'connection', online: true })
    await Promise.all([
      post({
        type: 'gift',
        user: 'Nova',
        team: 'blue',
        id: 'g' + i,
        final: true,
        giftId: i % 3 ? 'small' : 'legendary',
      }),
      ...Array.from({ length: 10 }, (_, k) =>
        post({ type: 'comment', id: 'c' + i + '-' + k, user: 'viewer' + k, text: k % 2 ? 'blue' : 'attack' }),
      ),
    ])
    await wait(Math.max(0, 100 - Date.now() + start))
  }
  await wait(1200)
  const r = await (await fetch(base + '/api/report', { headers: { Authorization: 'Bearer op' } })).json()
  console.log(r.diagnostics, r.totals)
  assert.equal(r.totals.comments, 10000)
  assert.equal(r.totals.gifts, 1000)
  assert.equal(r.diagnostics.giftsShown, 1000)
  assert.equal(r.diagnostics.expired, 0)
  assert.equal(r.sessions[0].presented, 1000)
  assert.equal(r.sessions[0].combatActivations, 0)
  assert.ok(
    r.diagnostics.giftP95 > 0 && r.diagnostics.giftP95 < 500,
    'Gift acknowledgement p95 must stay below 500 ms',
  )
} finally {
  child.kill()
  await browser?.close()
}
