import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
const duration = Number(process.env.SOAK_SECONDS ?? 7200) * 1000
assert.ok(Number.isFinite(duration) && duration >= 5000)
const child = spawn(process.execPath, ['src/server.ts'], {
  env: { NODE_ENV: 'production', ARENA_DB: ':memory:', PORT: '0', OPERATOR_TOKEN: 'local' },
})
let browser
try {
  const [line] = await once(child.stdout, 'data')
  const base = String(line).trim().split(' ').at(-1)
  const headers = { Authorization: 'Bearer local', 'Content-Type': 'application/json' }
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--enable-precise-memory-info'],
  })
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + '/scene')
  await page.locator('canvas').waitFor()
  for (const action of ['simulate', 'auto'])
    assert.ok(
      (await fetch(base + '/api/action', { method: 'POST', headers, body: JSON.stringify({ action }) })).ok,
    )
  const start = Date.now()
  let lastFight = start,
    battles = 0
  do {
    await wait(Math.min(30000, duration - (Date.now() - start)))
    const stats = await page.evaluate(() => ({
      fps: Number(document.querySelector('#ring').dataset.fps),
      heap: performance.memory.usedJSHeapSize,
    }))
    const { totals, diagnostics } = await (await fetch(base + '/api/report', { headers })).json()
    const now = Date.now()
    if (totals.battles > battles) {
      lastFight = now
      battles = totals.battles
    }
    const serverKB =
      process.platform === 'linux'
        ? Number(readFileSync('/proc/' + child.pid + '/status', 'utf8').match(/VmRSS:\s+(\d+)/)[1])
        : undefined
    console.log(
      JSON.stringify({
        seconds: (now - start) / 1000,
        serverKB,
        ...stats,
        totals,
        expired: diagnostics.expired,
        errors,
      }),
    )
    assert.equal(errors.length, 0)
    assert.ok(stats.fps > 0 && now - lastFight < 150000 && diagnostics.scene)
    assert.equal(diagnostics.expired, 0)
  } while (Date.now() - start < duration)
} finally {
  child.kill()
  await browser?.close()
}
