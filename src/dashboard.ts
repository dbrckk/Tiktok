import { fighters, signatures, formats, stages, type Options } from './options.ts'

const tabs = ['Live Control', 'Game Modes', 'Fighters', 'Gifts', 'Community', 'Analytics', 'Connection']
const ids = ['0', '1', '5', '2', '6', '3', '4']
export const navigation =
  '<nav>' + tabs.map((tab, i) => '<button data-tab="' + ids[i] + '">' + tab + '</button>').join('') + '</nav>'
const choices = (names: string[]) =>
  ['Automatic', ...names].map((name, i) => '<option value="' + (i - 1) + '">' + name + '</option>').join('')
export const panels = `
<section class="panel" data-view="1">
 <div class="panel-head"><h2>Game modes</h2></div>
 <form id="settings" class="panel-body">
  <label>Format<select name="format">${formats.map((f, i) => '<option value="' + i + '">' + f + '</option>').join('')}</select></label>
  <label>Community challenge every third round<input type="checkbox" name="challenges"></label>
  <label>Rotate after each series<input type="checkbox" name="rotate"></label>
  <label>Break every N rounds (0 off)<input type="number" min="0" max="100" name="breakEvery" required></label>
  <label>Break length (seconds)<input type="number" min="5" max="600" name="breakSeconds" required></label>
  <label>Adaptive frame rate<input type="checkbox" name="adaptive"></label>
  <label>Preset<select id="preset"><option value="">Custom</option><option>Quick duel</option><option>Boss night</option><option>Arcade rotation</option></select></label>
  <label>Next round (seconds)<select name="duration"><option>30</option><option>60</option><option>90</option></select></label>
  <label>Damage (%)<input type="number" min="75" max="125" name="power" required></label>
  <label>Frame limit<select name="fps"><option>60</option><option>30</option></select></label>
  <label>Bottom margin (%)<input type="number" min="0" max="12" name="margin" required></label>
  <label>High contrast<input type="checkbox" name="contrast"></label>
  <label>Session minutes (0 unlimited)<input type="number" min="0" max="1440" name="sessionMinutes" required></label>
  <label>Stop at (local time)<input type="datetime-local" name="end"></label>
  <label>Retain sessions (days)<input name="retention" type="number" min="1" max="365" required></label>
  <label>Hide names (comma separated)<input name="hiddenNames" maxlength="1024"></label>
  <button class="primary">Save settings</button>
 </form>
</section>
<section class="panel" data-view="5">
  <div class="panel-head"><h2>Fighters & arena</h2></div>
  <div class="panel-body"><div class="roster">${fighters.map((f, i) => '<div><i class="portrait p' + i + '"></i>' + f + '<small>' + signatures[i] + '</small></div>').join('')}</div>
  <p>Transformations · Volt lightning, Inferno flame, Venom plasma, Titan shockwaves.</p>
  <label>Arena<select form="settings" name="stage">${choices(stages)}</select></label>
  <label>Blue fighter<select form="settings" name="blue">${choices(fighters)}</select></label>
  <label>Orange fighter<select form="settings" name="orange">${choices(fighters)}</select></label>
  <p>Tournament brackets pick both fighters. In cooperative modes the enemy is automatic.</p>
  <button form="settings" class="primary">Save lineup</button></div>
</section>
<section class="panel" data-view="6">
  <div class="panel-head"><h2>Daily leaderboard · UTC</h2></div>
  <div class="panel-body stats">
    <strong>Earn XP for joining a round and using moves.</strong><div id="ranking"></div>
    <p>Each level takes 25 XP. Player tags are anonymous.</p>
  </div>
</section>
<section class="panel" data-view="3">
 <div class="panel-head"><h2>Session comparison</h2><button class="secondary" id="csv">Export CSV</button></div>
 <div class="panel-body stats">
  <div id="metrics"></div><strong>Gift activity</strong><div id="breakdown"></div><strong>Triggered effects</strong><div id="activations"></div>
  <strong>Mode participation</strong><div id="modes"></div>
  <label>LIVE reports<select id="period"><option>Daily</option><option>Weekly</option><option>Monthly</option></select></label>
  <div id="periods"></div><div id="sessions"></div>
  <label>Import verified payouts (CSV)<input type="file" id="import" accept=".csv"></label>
  <form id="payout"><label>LIVE session<select name="session" required></select></label>
    <label>Verified payout (USD)<input type="number" name="amount" min="0" step="0.01" required></label>
    <button class="secondary">Record payout</button></form>
 </div>
</section>
<section class="panel" data-view="4">
 <div class="panel-head"><h2>Connection check</h2></div>
 <div class="panel-body stats">
  <p>Configure LIVE_FEED_URL for a WebSocket bridge or LIVE_INGEST_TOKEN for HTTP. Restart the server, then complete each check.</p>
  <label>Input<select id="provider"><option>HTTP</option><option>WebSocket</option></select></label>
  <div id="guide"></div><div id="checks"></div>
  <button id="rehearse" class="secondary">Confirm scene rehearsal</button>
  <label>Replay JSON lines in test mode<input type="file" id="replay" accept=".jsonl,.ndjson"></label><strong>Feed diagnostics</strong><div id="diagnostics"></div>
 </div>
</section>`

type Session = {
  id: string
  mode: string
  started: number
  updated: number
  comments: number
  likes: number
  battles: number
  seconds: number
  participants: number
  returningPlayers: number
  giftEvents: number | null
  presented: number | null
  combatActivations: number | null
  supporters: number
  gifts: number
  payout: number | null
}
type Report = {
  community: { tag: string; score: number; wins: number; lifetime: number }[]
  modes: {
    format: number
    stage: number
    fighterA: number
    fighterB: number
    matches: number
    players: number
  }[]
  periods: { period: string; broadcasts: number; hours: number; payout: number | null }[][]
  sessions: Session[]
  session: string
  options: Options
  heartbeat: number | null
  effects: { move: string; count: number }[]
  breakdown: { gift: string; move: string; quantity: number }[]
  diagnostics: {
    giftP95: number | null
    giftP50: number | null
    coverage: number | null
    received: number
    expired: number
    rejected: number
    queueDepth: number
    adapter: string
    sourceLag: number | null
    giftLatency: number
    giftsShown: number
    joined: boolean
    command: boolean
    source: string
    rate: number
    latency: number
    duplicates: number
    reconnects: number
    error: string
    scene: boolean
    rendering: boolean
    online: boolean
    mapped: boolean
  }
}
const byId = (id: string) => document.getElementById(id)!
const minutes = (s: Session) => Math.max((s.updated - s.started) / 60000, 1 / 60)
function summary(s: Session) {
  const earnings =
    s.payout === null
      ? ''
      : ' · $' + (s.payout / 100).toFixed(2) + ' ($' + ((s.payout * 0.6) / minutes(s)).toFixed(2) + '/h)'
  return (
    new Date(s.started).toLocaleString('en-US') +
    ' · ' +
    s.mode +
    ' · ' +
    s.battles +
    ' fights · ' +
    s.gifts +
    ' gifts' +
    earnings
  )
}

export function dashboard(send: (body: unknown) => Promise<void>) {
  const settings = byId('settings') as HTMLFormElement
  const payout = byId('payout') as HTMLFormElement
  let initialized = false
  let sessions: Session[] = []
  function select(index: string) {
    document
      .querySelectorAll<HTMLElement>('[data-view]')
      .forEach((panel) => (panel.hidden = panel.dataset.view !== index))
    document
      .querySelectorAll<HTMLElement>('[data-tab]')
      .forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.tab === index)))
  }
  document
    .querySelectorAll<HTMLElement>('[data-tab]')
    .forEach((button) => (button.onclick = () => select(button.dataset.tab!)))
  select('0')
  const preset = byId('preset') as HTMLSelectElement
  preset.onchange = () => {
    if (!preset.selectedIndex) return
    const format = settings.elements.namedItem('format') as HTMLSelectElement
    format.value = preset.selectedIndex === 2 ? '1' : '0'
    const rotate = settings.elements.namedItem('rotate') as HTMLInputElement
    rotate.checked = preset.selectedIndex === 3
    const length = settings.elements.namedItem('duration') as HTMLSelectElement
    length.value = preset.selectedIndex === 1 ? '30' : '60'
  }
  const input = byId('provider') as HTMLSelectElement
  input.onchange = () => {
    byId('guide').textContent =
      input.value === 'HTTP'
        ? 'Set LIVE_INGEST_TOKEN and send authenticated events to POST /api/live.'
        : 'Set LIVE_FEED_URL and optional FEED_TOKEN for a normalized WebSocket bridge.'
  }
  input.dispatchEvent(new Event('change'))
  let rehearsed = false
  byId('rehearse').onclick = () => {
    rehearsed = true
  }
  for (const id of ['import', 'replay']) {
    const chooser = byId(id) as HTMLInputElement
    chooser.onchange = async () => {
      const file = chooser.files?.[0]
      if (!file) return
      chooser.value = ''
      try {
        if (file.size > 7000) throw Error('Use a file under 7 KB.')
        const lines = (await file.text()).trim().split(/\r?\n/)
        if (id === 'replay') {
          await send({ action: 'replay', events: lines.map((line) => JSON.parse(line)) })
        } else {
          const columns = lines.shift()?.split(',') ?? []
          const rows = lines.map((line) => {
            const values = line.split(',')
            const amount = values[columns.indexOf('payoutUSD')]
            if (!/^\d+(\.\d{1,2})?$/.test(amount))
              throw Error('Use id,payoutUSD columns with positive amounts.')
            return { id: values[columns.indexOf('id')], cents: Math.round(Number(amount) * 100) }
          })
          if (confirm('Replace the verified payout totals for ' + rows.length + ' sessions?'))
            await send({ action: 'import', rows })
        }
      } catch (error) {
        byId('feedback').textContent = String(error)
      }
    }
  }
  settings.onsubmit = (event) => {
    event.preventDefault()
    const form = new FormData(settings)
    const options = Object.fromEntries([...form].map(([key, value]) => [key, Number(value)]))
    const end = String(form.get('end'))
    void send({
      action: 'settings',
      options: {
        ...options,
        adaptive: form.has('adaptive'),
        rotate: form.has('rotate'),
        challenges: form.has('challenges'),
        contrast: form.has('contrast'),
        hiddenNames: form.get('hiddenNames'),
        end: end ? Date.parse(end) : 0,
      },
    })
  }
  payout.onsubmit = (event) => {
    event.preventDefault()
    const form = new FormData(payout)
    void send({
      action: 'payout',
      session: form.get('session'),
      cents: Math.round(Number(form.get('amount')) * 100),
    })
  }
  byId('csv').onclick = () => {
    if (!sessions.length) return
    const rows = sessions.map((s) => {
      const { payout, ...metrics } = s
      return {
        ...metrics,
        returningPercent: ((100 * s.returningPlayers) / Math.max(1, s.participants)).toFixed(1),
        supporterPercent: ((100 * s.supporters) / Math.max(1, s.participants)).toFixed(1),
        commentsPerMinute: (s.comments / minutes(s)).toFixed(1),
        averageFightSeconds: (s.seconds / Math.max(1, s.battles)).toFixed(1),
        payoutUSD: payout === null ? '' : (payout / 100).toFixed(2),
        usdPerHour: payout === null ? '' : ((payout * 0.6) / minutes(s)).toFixed(2),
      }
    })
    const lines = [Object.keys(rows[0]), ...rows.map((s) => Object.values(s))]
    const url = URL.createObjectURL(
      new Blob([lines.map((line) => line.join(',')).join('\r\n')], { type: 'text/csv' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = 'arena-sessions.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (report: Report) => {
    sessions = report.sessions
    if (!initialized) {
      for (const [key, value] of Object.entries(report.options)) {
        const input = settings.elements.namedItem(key) as HTMLInputElement
        if (typeof value === 'boolean') input.checked = Boolean(value)
        else if (key === 'end') {
          const time = new Date(Number(value))
          input.value = value
            ? new Date(+time - time.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
            : ''
        } else input.value = String(value)
      }
      initialized = true
    }
    const session = sessions.find((s) => s.id === report.session)

    const d = report.diagnostics
    if (!d.rendering || !d.online || !d.mapped) rehearsed = false
    const ready = d.online && d.rendering && d.source !== 'Local' && d.joined && d.command && d.mapped
    ;(byId('rehearse') as HTMLButtonElement).disabled = !ready
    const checks: [boolean, string][] = [
      [d.source !== 'Local', 'Configure an event source'],
      [report.heartbeat !== null && report.heartbeat <= 15 && d.online, 'Receive a heartbeat'],
      [d.joined, 'Send a team command'],
      [d.command, 'Test a combat move'],
      [d.mapped, 'Send a mapped gift'],
      [d.rendering, 'Open the scene and verify active rendering'],
      [rehearsed && ready, 'Confirm a supervised rehearsal'],
    ]
    byId('checks').textContent = checks.map(([ok, label]) => (ok ? '✓  ' : '○  ') + label).join('\n')
    byId('diagnostics').textContent =
      d.source +
      ' · ' +
      d.adapter +
      ' · ' +
      (d.sourceLag === null ? 'No timestamp' : d.sourceLag + ' ms source delay') +
      '\n' +
      d.rate +
      ' events/s · ' +
      d.latency +
      ' ms processing\n' +
      d.duplicates +
      ' duplicates · ' +
      d.reconnects +
      ' reconnects\nLast heartbeat ' +
      (report.heartbeat === null ? 'pending' : report.heartbeat + 's ago') +
      '\n' +
      d.error
    byId('diagnostics').textContent +=
      '\n' +
      d.giftsShown +
      ' gift acknowledgements · ' +
      d.giftLatency +
      ' ms last round trip' +
      (d.giftP95 === null ? '' : ' · p95 ' + d.giftP95 + ' ms')
    byId('diagnostics').textContent +=
      '\n' +
      d.received +
      ' received · ' +
      d.queueDepth +
      ' pending · ' +
      d.expired +
      ' expired\n' +
      (d.coverage === null ? 'No gifts' : d.coverage + '% presented') +
      ' · p50 ' +
      (d.giftP50 ?? '—') +
      ' ms · ' +
      d.rejected +
      ' rejected commands'
    byId('ranking').textContent =
      report.community
        .map((p, i) => {
          const level = 1 + Math.floor(p.lifetime / 25)
          return (
            i +
            1 +
            '. ' +
            p.tag +
            ' · ' +
            (level >= 10 ? 'Legend' : level >= 4 ? 'Veteran' : 'Pilot') +
            ' Lv ' +
            level +
            ' · ' +
            p.score +
            ' XP · ' +
            p.wins +
            ' wins'
          )
        })
        .join('\n') || 'No players today'
    byId('modes').textContent =
      report.modes
        .map(
          (row) =>
            formats[row.format] +
            ' · ' +
            stages[row.stage] +
            ' · ' +
            fighters[row.fighterA] +
            ' vs ' +
            (fighters[row.fighterB] ?? 'Omega') +
            ' · ' +
            row.matches +
            ' fights · ' +
            row.players +
            ' entries',
        )
        .join('\n') || 'Waiting for the first result'
    const period = byId('period') as HTMLSelectElement
    const drawPeriods = () => {
      byId('periods').textContent =
        report.periods[period.selectedIndex]
          .map(
            (row) =>
              row.period +
              ' · ' +
              row.broadcasts +
              ' streams · ' +
              row.hours.toFixed(2) +
              ' h · ' +
              (row.payout === null ? 'Unverified' : '$' + (row.payout / 100).toFixed(2)),
          )
          .join('\n') || 'No sessions'
    }
    period.onchange = drawPeriods
    drawPeriods()
    if (!session) {
      byId('metrics').textContent = 'Start a broadcast to collect stats.'
      byId('sessions').textContent = sessions.map(summary).join('\n')
      payout.hidden = true
      return
    }
    byId('metrics').textContent =
      session.participants +
      ' unique · ' +
      session.returningPlayers +
      ' returning · ' +
      session.supporters +
      ' supporters\n' +
      (session.comments / minutes(session)).toFixed(1) +
      ' comments/min · ' +
      (session.likes / minutes(session)).toFixed(1) +
      ' likes/min\n' +
      (session.seconds / Math.max(1, session.battles)).toFixed(1) +
      's average fight'
    if (session.giftEvents)
      byId('metrics').textContent +=
        '\n' +
        session.giftEvents +
        ' streaks · ' +
        session.presented +
        ' presented · ' +
        session.combatActivations +
        ' combat activations'
    byId('activations').textContent =
      report.effects.map((e) => e.move + ' × ' + e.count).join(' · ') || 'No effects yet'
    byId('breakdown').textContent =
      report.breakdown.map((b) => b.gift + ' · ' + b.move + ' × ' + b.quantity).join('\n') || 'No gifts yet'
    byId('sessions').textContent = sessions.map(summary).join('\n')
    const live = sessions.filter((s) => s.mode === 'live')
    const choices = payout.elements.namedItem('session') as HTMLSelectElement
    if (choices.options[0]?.value !== live[0]?.id)
      choices.replaceChildren(...live.map((s) => new Option(summary(s), s.id)))
    payout.hidden = !live.length
  }
}
