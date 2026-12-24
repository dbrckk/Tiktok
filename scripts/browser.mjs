import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const dir = mkdtempSync(join(tmpdir(), 'arena-browser-'))
let child, browser, base, token
async function start() {
  child = spawn(process.execPath, ['src/server.ts'], {
    env: {
      NODE_ENV: 'production',
      ARENA_DB: join(dir, 'test.sqlite'),
      ARENA_MODE: 'test',
      PORT: base ? new URL(base).port : '0',
    },
  })
  child.stderr.pipe(process.stderr)
  const [line] = await once(child.stdout, 'data')
  base = String(line).trim().split(' ').at(-1)
  token = (await (await fetch(base + '/api/session')).json()).token
}
async function stop() {
  if (child?.exitCode === null && !child.killed) {
    child.kill()
    await once(child, 'exit')
  }
}
async function action(action, extra = {}) {
  const response = await fetch(base + '/api/action', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...extra }),
  })
  assert.ok(response.ok)
  return (await response.json()).state
}
try {
  await start()
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
  const dash = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  const scene = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true })
  const errors = []
  for (const page of [dash, scene]) {
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(12000)
  }
  dash.on('dialog', (d) => d.accept())
  await dash.goto(base + '/dashboard')
  await scene.goto(base + '/scene')
  await scene.locator('canvas').waitFor()
  const tab = (name) => dash.getByRole('button', { name, exact: true }).click()
  for (const width of [320, 390, 768, 1440]) {
    await dash.setViewportSize({ width, height: 900 })
    for (const name of [
      'Game Modes',
      'Fighters',
      'Gifts',
      'Community',
      'Analytics',
      'Connection',
      'Live Control',
    ]) {
      await tab(name)
      assert.ok(
        await dash.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        name + ' overflow at ' + width,
      )
    }
  }
  for (const [format, label] of ['CLASSIC', 'OMEGA', 'SURVIVAL', 'SEMIFINAL'].entries()) {
    await tab('Game Modes')
    await dash.selectOption('[name=format]', String(format))
    const response = dash.waitForResponse((r) => r.url().endsWith('/api/action'))
    await dash.click('#settings button')
    assert.ok((await response).ok())
    await tab('Live Control')
    await dash.click('#begin')
    await dash.click('#start')
    await scene.locator('.series-score span', { hasText: label }).waitFor()
    await dash.click('[data-sim="attack:blue"]')
    const gift = {
      type: 'gift',
      team: 'blue',
      id: 'gift' + format,
      user: 'Nova',
      giftId: 'legendary',
      quantity: 2,
      final: true,
    }
    const state = await action('replay', {
      events: [gift, gift, { ...gift, id: 'pair' + format, giftId: 'small' }],
    })
    await scene.locator('#banner div[data-tier=legendary]').waitFor()
    await scene.locator('#banner div[data-tier=special]').waitFor()
    assert.equal(state.format, format)
    assert.equal(await scene.locator('#banner div:not(:empty)').count(), 2)
    if (process.env.SHOTS) await scene.screenshot({ path: join(process.env.SHOTS, 'mode' + format + '.png') })
    await dash.click('#end')
    await scene.getByText('Thanks for playing').waitFor()
    console.log(label, 'passed')
  }
  await action('settings', { options: { format: 0, duration: 30, breakEvery: 1, breakSeconds: 5 } })
  await action('begin')
  await action('auto')
  await scene.getByText(/Join now/).waitFor()
  await action('replay', { events: [{ type: 'connection', online: false }] })
  await scene.getByText('Connection interrupted').waitFor()
  await action('replay', { events: [{ type: 'connection', online: true }] })
  await scene.getByText(/Join now/).waitFor()
  await stop()
  await start()
  await scene.locator('#show', { hasText: 'Paused' }).waitFor()
  await action('start')
  await scene.getByText(/INTERMISSION/).waitFor({ timeout: 75000 })
  await action('end')
  await scene.getByText('Thanks for playing').waitFor()
  assert.deepEqual(errors, [])
  console.log('Reconnection, restart and scheduled break passed')
} finally {
  await browser?.close()
  await stop()
  rmSync(dir, { recursive: true, force: true })
}
