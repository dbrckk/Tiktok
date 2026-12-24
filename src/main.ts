import { presenter } from './presentation.ts'
import './style.css'
import { Arena, giftMoves, type Battle, type Team } from './game.ts'
import { dashboard, navigation, panels } from './dashboard.ts'
import { defaults, fighters, formats, type Options } from './options.ts'
import { lineup, fight } from './fight.ts'

type State = ReturnType<Arena['snapshot']> & {
  broadcast: string
  options: Options
  mode: string
  simulate: boolean
  heartbeat: number | null
  history: (Battle & { time: number; mode: string })[]
  gifts: Record<string, string>
}
const scene = location.pathname === '/scene'
const app = document.querySelector<HTMLDivElement>('#app')!
let state: State = {
  ...new Arena().snapshot(),
  options: defaults,
  broadcast: 'ready',
  mode: 'demo',
  simulate: false,
  heartbeat: null,
  history: [],
  gifts: {},
}
let connected = false
let token = ''

const arena = `
  <div class="arena" id="arena">
    <div class="arena-top"><span><i></i> ROBOT ARENA</span><span id="round">ROUND 01</span></div>
    <div class="timer" id="timer">01:00</div>
    <div id="broadcast-mode"></div>
    <div class="arena-art" id="ring"></div>
    <div id="support"></div><div id="crowd"><span id="goal"></span><i></i></div><div id="notice"></div>
    <div id="finisher" hidden></div><div id="show" hidden></div>
    <div id="banner" hidden></div><div id="zones" hidden>Reserved overlay area</div>
    <div class="match-status" id="match-status" aria-live="polite">WAITING</div>
    <div class="scoreboard">
      <div class="team blue"><span>BLUE · <b id="blue-name"></b></span><strong id="blue-score">1000</strong><small>HP</small><progress id="blue-hp" max="1000" value="1000" aria-label="Blue health"></progress><meter id="blue-energy" max="100" aria-label="Blue energy"></meter><small id="blue-power"></small></div>
      <span class="score-dash">–</span>
      <div class="team orange"><span>ORANGE · <b id="orange-name"></b></span><strong id="orange-score">1000</strong><small>HP</small><progress id="orange-hp" max="1000" value="1000" aria-label="Orange health"></progress><meter id="orange-energy" max="100" aria-label="Orange energy"></meter><small id="orange-power"></small></div>
    </div>

    <div class="series-score" aria-label="Series score">
      <strong class="blue" id="blue-wins">0</strong><span>CLASSIC DUEL</span><strong class="orange" id="orange-wins">0</strong>
    </div>
    <p class="arena-footer"><span id="join">Type blue or orange to join.</span><br><strong>attack · shield · heal · charge · ultimate</strong></p><div id="legend"></div>
    <div class="effect" id="effect" aria-hidden="true">✦</div>
  </div>`

if (scene) {
  document.body.classList.add('scene')
  app.innerHTML = arena
} else {
  app.innerHTML = `
    <header class="masthead">
      <a class="brand" href="/"><span class="brand-icon" aria-hidden="true">✦</span> ROBOT<span>ARENA</span></a>
      <div class="header-right"><span class="connection"><i id="connection-dot"></i><span id="connection">Connecting…</span></span><a class="button secondary scene-link" href="/scene" target="_blank" rel="noopener">Open scene</a></div>
    </header>
    <main>
      <div class="intro"><div><p class="section-label">BROADCAST CONTROL</p><h1>LIVE <em>Control</em></h1><p>Run the arena and test audience interactions.</p></div><span class="mode" id="mode">DEMO MODE</span></div>
      ${navigation}
      <div class="dashboard">
        <section class="panel stage"><div class="panel-head"><h2><span aria-hidden="true">▣</span> Scene preview</h2><button class="secondary" id="safe">Safe zones · 9:16</button></div><div class="stage-body">${arena}</div></section>
        <div class="sidebar">
          <section class="panel control" data-view="0">
            <div class="panel-head"><h2><span aria-hidden="true">◉</span> Round controls</h2></div>
            <div class="panel-body">
              <div class="button-pair"><button class="secondary" id="begin" data-action="begin">Begin broadcast</button><button class="secondary" id="end" data-action="end">End broadcast</button></div>
              <div class="control-state"><span>Round status</span><strong id="control-state">Waiting</strong></div>
              <div class="control-state"><span>Series wins</span><strong id="control-series">Blue 0 · Orange 0</strong></div>
              <button class="primary" data-action="new-series" id="new-series" hidden>New series</button>
              <button class="primary" data-action="start" id="start">▶ &nbsp; Start round</button>
              <div class="button-pair"><button class="secondary" data-action="pause" id="pause">Pause</button><button class="secondary" data-action="reset" id="reset">Reset round</button></div>
              <div class="button-pair"><button id="auto" class="secondary" data-action="auto">Auto Play</button><button class="stop" data-action="stop">Emergency stop</button></div>
              <button class="toggle-row" data-action="effects" id="effects" role="switch" aria-checked="true"><span><strong>Gift effects</strong><small>On-screen animations</small></span><span class="switch" aria-hidden="true"></span></button>
            </div>
          </section>
          <section data-view="0" class="panel simulator" id="simulator">
            <div class="panel-head"><h2><span aria-hidden="true">⚡</span> Simulator</h2></div>
            <div class="panel-body">
              <button class="secondary" data-action="simulate" id="simulate">Simulate audience</button>
              <label>Gift ID <select id="gift-id"></select></label>
              <div class="button-pair">${['blue', 'orange'].map((team) => `<div class="commands">${['comment', 'attack', 'heal', 'shield', 'charge', 'ultimate', 'dance', 'gift', 'like'].map((type) => `<button class="${team}-button" data-sim="${type}:${team}">${team} ${type === 'comment' ? 'join' : type}</button>`).join('')}</div>`).join('')}</div>
            </div>
          </section>
          ${panels}
          <section class="panel" data-view="3">
            <div class="panel-head"><h2>Session activity</h2></div>
            <div class="panel-body stats">
              <strong id="teams"></strong><span id="counts"></span><span id="health"></span>
              <strong>Top contributors</strong><div id="leaders"></div>
              <strong>Latest events</strong><div id="recent"></div>
              <details><summary>Battle history</summary><div id="history"></div></details>
            </div>
          </section>
          <section class="panel" data-view="2">
            <div class="panel-body stats">
              <strong>Gift mapping</strong>
              <span id="cooldowns"></span>
              <label>Local preview<select id="tier-preview">${giftMoves.map((tier) => '<option>' + tier + '</option>').join('')}</select></label>
              <button class="secondary" id="preview">Preview effect on dashboard</button>
              <p id="preview-hint">Preview effects stay on this dashboard.</p>
                <form id="mapping"><label>One gift ID and move per line. Use special, shield, ultimate, transform, legendary or celebrate.
                  <textarea rows="4" id="gift-map" required></textarea>
                </label><button class="secondary" id="save-map">Save mapping</button></form>
            </div>
          </section>
          <section class="panel auth" id="auth" hidden>
            <form id="auth-form" class="panel-body"><label for="key">Operator key</label><input id="key" type="password" required autocomplete="off"><button class="primary">Unlock controls</button></form>
          </section>
          <p id="feedback" role="status"></p>
        </div>
      </div>
    </main>`
}

const get = (id: string) => document.getElementById(id)
function update(id: string, value: string) {
  const element = get(id)
  if (element && element.textContent !== value) element.textContent = value
}

const ring = get('ring')!
let lastFrame = performance.now()
let previewId = 0
let preview: { move: import('./game.ts').Move; until: number; id: number } | undefined
void fight(ring, () => {
  lastFrame = performance.now()
  if (preview && preview.until > lastFrame) {
    const hit = {
      id: 1000000000 + preview.id,
      move: preview.move,
      team: 'blue' as const,
      amount: 0,
      critical: false,
    }
    return {
      ...state,
      phase: 'running',
      winner: null,
      champion: null,
      hit,
      hits: [hit],
      shield: { blue: hit.move === 'shield', orange: false },
    }
  }
  return state
}).catch(() => {
  lastFrame = 0
})
if (scene)
  setInterval(() => {
    if (document.hidden) {
      lastFrame = performance.now()
      return
    }
    if (
      performance.now() - lastFrame > 15000 &&
      Date.now() - Number(sessionStorage.getItem('lastRepair')) > 60000
    ) {
      sessionStorage.setItem('lastRepair', String(Date.now()))
      location.reload()
    }
  }, 5000)
let latestNotice = 0
const notices: Array<State['notices'][number]> = []
setInterval(() => {
  const batch = notices.splice(0, Math.max(1, Math.ceil(notices.length / 4)))
  const item = batch.at(-1)
  if (!item || (state.winner && state.mvp)) return
  update('notice', item.text + (batch.length > 1 ? ' +' + (batch.length - 1) : ''))
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    get('notice')!.animate(
      [
        { opacity: 0.25, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 180 },
    )
  }
  if (item.gift) playEffect(item.gift)
}, 450)
let lastMapping = ''
const phases = {
  idle: 'Waiting',
  waiting: 'Join a team',
  countdown: 'Get ready',
  running: 'In progress',
  paused: 'Paused',
  finished: 'Finished',
}
function render() {
  const active = connected && state.online

  const coop = state.format === 1 || state.format === 2
  update('join', coop ? 'Type join to fight together · help' : 'Type blue or orange to join · help')
  const formatLabel =
    state.format === 1
      ? 'OMEGA · PHASE ' + state.bossPhase
      : state.format === 2
        ? 'SURVIVAL · WAVE ' + state.round + '/5'
        : state.format === 3
          ? state.bracket === 2
            ? 'FINAL'
            : 'SEMIFINAL ' + (state.bracket + 1)
          : 'CLASSIC · FIRST TO 3'
  document.querySelector('.series-score span')!.textContent = formatLabel
  const challenge = state.challenge
  const task = challenge
    ? challenge.value >= challenge.target
      ? '✓ ' + challenge.name
      : challenge.name + ' ' + challenge.value + '/' + challenge.target
    : 'Free moves'
  update(
    'goal',
    state.boostSeconds
      ? 'SURGE · +50% damage · ' + state.boostSeconds + 's'
      : task + ' · Crowd ' + state.crowd + '/100',
  )
  get('crowd')!.style.setProperty('--progress', (state.boostSeconds ? 100 : state.crowd) + '%')
  update('round', 'ROUND ' + String(state.round).padStart(2, '0'))
  update('timer', '0' + Math.floor(state.seconds / 60) + ':' + String(state.seconds % 60).padStart(2, '0'))
  const pair = lineup(state)
  for (const item of state.notices) {
    if (item.id > latestNotice) {
      notices.push(item)
      latestNotice = item.id
    }
  }
  if (notices.length > 32) notices.splice(0, notices.length - 32)
  get('arena')!.style.setProperty('--safe', state.options.margin * 1.7778 + 'cqw')
  get('arena')!.classList.toggle('contrast', state.options.contrast)
  const gifts = Object.entries(state.gifts)
  const gift = gifts[Math.floor(state.seconds / 4) % gifts.length]
  update(
    'legend',
    state.phase === 'finished'
      ? state.auto
        ? 'Next lobby in ' + state.seconds + 's · Type dance'
        : 'Type dance to celebrate'
      : gift
        ? 'Gift · ' + gift[0] + ' → ' + (state.giftCombat ? gift[1] : 'celebration')
        : '',
  )
  for (const team of ['blue', 'orange'] as const) {
    const index = pair[team]
    update(team + '-name', fighters[index] ?? 'Omega')
    const card = document.querySelector('.team.' + team) as HTMLElement
    card.dataset.fighter = String(index)
    const hp = get(team + '-hp') as HTMLProgressElement
    hp.max = state.maxHP[team]
    card.classList.toggle('charged', state.energy[team] >= 100)
    update(team + '-power', state.energy[team] + '% ENERGY · ' + state.streak[team] + ' STREAK')
    ;(get(team + '-energy') as HTMLMeterElement).value = state.energy[team]
    update(team + '-score', String(state.hp[team]))
    ;(get(team + '-hp') as HTMLProgressElement).value = state.hp[team]
  }
  update('broadcast-mode', state.mode === 'live' ? 'LIVE' : state.mode.toUpperCase() + ' · SIMULATED')
  update(
    'support',
    state.winner
      ? (state.winner === 'tie' ? 'Draw' : (fighters[pair[state.winner]] ?? 'Omega') + ' wins') +
          ' · ' +
          (state.blue + state.orange) +
          ' players · ' +
          state.decision
      : state.supporter || (coop ? 'Team up against the enemy' : 'Choose your fighter'),
  )
  const result = coop
    ? state.winner === 'blue'
      ? 'Team victory'
      : 'Team defeated'
    : state.winner === 'tie'
      ? 'Draw'
      : state.winner === 'blue'
        ? 'Blue wins the round'
        : 'Orange wins the round'
  const status = !active
    ? 'Waiting for connection'
    : state.phase === 'paused'
      ? 'Paused'
      : state.champion
        ? coop
          ? result
          : state.champion === 'blue'
            ? 'Blue wins the series'
            : 'Orange wins the series'
        : state.winner
          ? result
          : phases[state.phase]
  const balance = state.hp.blue / state.maxHP.blue - state.hp.orange / state.maxHP.orange
  const leader = balance === 0 ? 'even' : balance > 0 ? 'blue' : 'orange'
  const stage = get('arena')!
  stage.dataset.lead = state.phase === 'running' ? leader : 'even'
  stage.classList.toggle('final-seconds', state.phase === 'running' && state.seconds <= 10)
  stage.dataset.result = state.winner ?? ''
  stage.classList.toggle('champion', Boolean(state.champion))
  const event = state.overtime
    ? 'Sudden death'
    : state.warning
      ? 'Incoming · ' + state.warning
      : state.arenaEvent || (state.seconds <= 10 ? 'Power up' : status)
  if (state.winner && state.mvp) update('notice', 'MVP · ' + state.mvp)
  update('match-status', active && state.phase === 'running' ? event : status)
  const intro =
    state.phase === 'countdown'
      ? fighters[pair.blue] + ' vs ' + (fighters[pair.orange] ?? 'Omega') + ' · ' + state.seconds
      : ''
  const overlay = !active
    ? 'Connection interrupted'
    : state.broadcast === 'ended'
      ? 'Thanks for playing'
      : state.phase === 'paused'
        ? 'Paused'
        : state.breakSeconds
          ? 'INTERMISSION · Back in ' + state.breakSeconds + 's'
          : state.phase === 'idle'
            ? 'Starting soon'
            : state.phase === 'waiting'
              ? 'Join now · ' + state.seconds + 's'
              : intro
  get('show')!.hidden = !overlay
  update('show', overlay)
  get('finisher')!.hidden = !state.winner || !!overlay
  update(
    'finisher',
    coop
      ? result
      : state.champion
        ? 'CHAMPION'
        : Math.min(state.hp.blue, state.hp.orange) === 0
          ? 'K.O.'
          : state.winner === 'tie'
            ? 'DRAW'
            : 'VICTORY',
  )
  update('blue-wins', String(state.series.blue))
  update('orange-wins', String(state.series.orange))
  if (scene) return
  update(
    'cooldowns',
    state.giftCombat
      ? 'Team cooldown · Blue ' +
          state.cooldownSeconds.blue +
          's / Orange ' +
          state.cooldownSeconds.orange +
          's'
      : 'Visual gifts only · no combat advantage',
  )
  update('control-state', status)
  update('control-series', 'Blue ' + state.series.blue + ' · Orange ' + state.series.orange)
  get('start')!.hidden = state.broadcast !== 'ended' && Boolean(state.champion) && state.phase !== 'paused'
  get('new-series')!.hidden = state.broadcast === 'ended' || !state.champion || state.phase === 'paused'
  update('connection', active ? 'Connected' : 'Disconnected')
  get('connection-dot')!.classList.toggle('online', active)
  get('auth')!.hidden = Boolean(token)
  get('simulator')!.hidden =
    state.mode === 'live' || document.querySelector('[data-tab="0"]')?.getAttribute('aria-pressed') !== 'true'
  get('simulate')!.hidden = state.mode !== 'demo'
  update('mode', state.mode.toUpperCase() + ' MODE')
  update('auto', 'Auto Play · ' + (state.auto ? 'On' : 'Off'))
  update('simulate', state.simulate ? 'Stop simulated audience' : 'Start simulated audience')
  update('teams', state.blue + state.orange + ' players · Blue ' + state.blue + ' / Orange ' + state.orange)
  update(
    'counts',
    Object.entries(state.totals)
      .map(([name, value]) => value + ' ' + name)
      .join(' · '),
  )
  update(
    'health',
    (state.mode === 'live'
      ? 'Last heartbeat ' + (state.heartbeat === null ? 'pending' : state.heartbeat + 's ago')
      : 'Local feed') + (state.giftCombat ? ' · Gift combat enabled' : ' · Visual gifts only'),
  )
  update('recent', state.recent.join('\n') || 'No events yet')
  update('leaders', state.leaders.join('\n') || 'No contributors yet')
  update(
    'history',
    state.history
      .map(
        (row) =>
          new Date(row.time).toLocaleString('en-US') +
          ' · ' +
          row.mode +
          ' · R' +
          row.round +
          ' · ' +
          row.winner +
          ' (' +
          row.blue +
          '–' +
          row.orange +
          ')' +
          (row.champion ? ' ★' : ''),
      )
      .join('\n') || 'No battles yet',
  )
  const mapping = Object.entries(state.gifts)
    .map(([id, move]) => id + ' ' + move)
    .join('\n')
  if (mapping !== lastMapping) {
    lastMapping = mapping
    const input = get('gift-map') as HTMLTextAreaElement
    input.value = mapping
    get('gift-id')!.replaceChildren(...Object.keys(state.gifts).map((id) => new Option(id, id)))
  }
  ;(get('save-map') as HTMLButtonElement).disabled = !token || !connected
  update(
    'start',
    state.phase === 'paused'
      ? '▶  Resume round'
      : state.phase === 'finished'
        ? '▶  Next round'
        : '▶  Start round',
  )
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-action], [data-sim]')) {
    button.disabled =
      !token ||
      !connected ||
      (button.id === 'start' && (!active || !['idle', 'finished', 'paused'].includes(state.phase))) ||
      (button.id === 'reset' && (state.phase === 'idle' || state.phase === 'finished')) ||
      (button.id === 'pause' &&
        (['idle', 'paused'].includes(state.phase) || (state.phase === 'finished' && !state.auto))) ||
      (Boolean(button.dataset.sim) &&
        !button.dataset.sim?.startsWith('dance:') &&
        (state.mode === 'live' || state.phase !== 'running'))
  }
  ;(get('begin') as HTMLButtonElement).disabled ||= state.broadcast === 'active'
  ;(get('end') as HTMLButtonElement).disabled ||= state.broadcast !== 'active'
  get('effects')!.setAttribute('aria-checked', String(state.effects))
}

let effectTimeout: number | undefined
function playEffect(team: Team) {
  const effect = get('effect')!
  window.clearTimeout(effectTimeout)
  effect.className = 'effect burst ' + team
  effect.replaceChildren(
    ...Array.from({ length: 10 }, (_, index) => {
      const spark = document.createElement('span')
      spark.textContent = '✦'
      spark.style.setProperty('--angle', index * 36 + 'deg')
      return spark
    }),
  )
  effectTimeout = window.setTimeout(() => {
    effect.className = 'effect'
  }, 1000)
}

function connect() {
  let first = true
  const socket = new WebSocket(
    (location.protocol === 'https:' ? 'wss://' : 'ws://') +
      location.host +
      (scene ? '/events?scene' : '/events'),
  )
  socket.addEventListener('open', () => {
    connected = true
    render()
  })
  const frameTimer = scene
    ? window.setInterval(() => {
        if (
          socket.readyState === WebSocket.OPEN &&
          !document.hidden &&
          ring.querySelector('canvas') &&
          performance.now() - lastFrame < 2000
        )
          socket.send('frame')
      }, 2000)
    : 0
  const banners = presenter(get('banner')!, socket, scene, playEffect)
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data) as { state: State; gift?: ReturnType<Arena['giftBanner']> }
    if (message.gift) return banners.add(message.gift)
    if (
      first ||
      state.queueRevision !== message.state.queueRevision ||
      !message.state.notices.length ||
      message.state.notices.at(-1)!.id < latestNotice
    ) {
      latestNotice = first ? (message.state.notices.at(-1)?.id ?? 0) : 0
      notices.length = 0
      update('notice', '')
    }
    first = false
    state = { ...state, ...message.state, options: { ...state.options, ...message.state.options } }
    render()
  })
  socket.addEventListener('close', () => {
    connected = false
    clearInterval(frameTimer)
    banners.close()
    notices.length = 0
    render()
    window.setTimeout(connect, 1000)
  })
}

async function post(route: string, body: unknown) {
  const response = await fetch('/api/' + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  })
  if (response.status === 401) {
    token = ''
    render()
  }
  if (!response.ok) throw new Error((await response.json()).error)
}

if (!scene) {
  get('safe')!.onclick = () => {
    get('zones')!.hidden = !get('zones')!.hidden
  }
  document.addEventListener('keydown', (event) => {
    if (
      !state ||
      event.repeat ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      (event.target as HTMLElement).matches('input,select,textarea,button')
    )
      return
    if (event.code === 'Space') {
      event.preventDefault()
      get(state.phase === 'paused' ? 'start' : 'pause')!.click()
    }
    if (event.key === 'Escape') document.querySelector<HTMLButtonElement>('[data-action=stop]')!.click()
  })
  const showReport = dashboard(async (body) => {
    try {
      await post('action', body)
      update('feedback', 'Saved')
      await refresh()
    } catch (error) {
      update('feedback', String(error))
    }
  })
  async function refresh() {
    if (!token) return
    try {
      const response = await fetch('/api/report', { headers: { Authorization: 'Bearer ' + token } })
      if (response.status === 401) {
        token = ''
        update('feedback', 'Invalid operator key')
        render()
        return
      }
      if (!response.ok) throw Error()
      const report = await response.json()
      const { recent, leaders, history, totals, simulate, heartbeat } = report
      Object.assign(state, { recent, leaders, history, totals, simulate, heartbeat })
      showReport(report)
      render()
    } catch {
      update('feedback', 'Session report unavailable')
    }
  }
  setInterval(refresh, 2000)
  document.querySelector('nav')!.addEventListener('click', () => render())
  void fetch('/api/session')
    .then((response) => response.json())
    .then((session) => {
      state.mode = session.mode
      token = session.token ?? ''
      void refresh()
      render()
    })
    .catch(() => update('feedback', 'Could not load the operator session.'))
  get('preview')!.onclick = () => {
    const move = (get('tier-preview') as HTMLSelectElement).value
    const names: Record<string, string> = {
      special: 'Energy strike',
      shield: 'Defensive barrier',
      ultimate: 'Signature ultimate',
      transform: 'Golden transformation',
      celebrate: 'Arena celebration',
      legendary: 'Legendary transformation',
    }
    update('preview-hint', names[move] + ' · dashboard preview only')
    preview = { move: move as import('./game.ts').Move, until: performance.now() + 1500, id: ++previewId }
  }
  get('mapping')!.addEventListener('submit', async (event) => {
    event.preventDefault()
    const lines = (get('gift-map') as HTMLTextAreaElement).value
      .trim()
      .split(/\n/)
      .map((line) => line.trim().split(/\s+/))
    if (lines.some((pair) => pair.length !== 2))
      return update('feedback', 'Enter one ID and one move per line.')
    try {
      await post('action', { action: 'configure', mapping: Object.fromEntries(lines) })
      update('feedback', 'Gift mapping saved.')
    } catch {
      update('feedback', 'Check the gift IDs and moves.')
    }
  })
  get('auth-form')!.addEventListener('submit', (event) => {
    event.preventDefault()
    const input = get('key') as HTMLInputElement
    token = input.value
    void refresh()
    input.value = ''
    render()
  })
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-action], [data-sim]')) {
    button.addEventListener('click', async () => {
      if (button.id === 'reset' && !confirm('Reset this fight and clear all current moves?')) return
      if (button.id === 'end' && !confirm('End the broadcast session and stop the arena?')) return
      update('feedback', '')
      try {
        button.disabled = true
        if (button.dataset.action) {
          await post('action', { action: button.dataset.action })
          await refresh()
        } else {
          const [type, team] = button.dataset.sim!.split(':')
          await post('simulate', { type, team, giftId: (get('gift-id') as HTMLSelectElement).value })
        }
        update('feedback', button.dataset.sim ? 'Test event sent' : 'Controls updated')
      } catch (error) {
        update('feedback', error instanceof Error ? error.message : 'Could not send the command.')
      } finally {
        render()
      }
    })
  }
}

render()
connect()
