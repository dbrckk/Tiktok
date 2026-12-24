import { providerEvent } from './provider.ts'
import { connectFeed } from './feed.ts'
import { history } from './history.ts'
import { createServer, type IncomingMessage } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { createServer as createVite } from 'vite'
import { WebSocket, WebSocketServer } from 'ws'
import { Arena, parseEvent, type Action, type LiveEvent } from './game.ts'

const arena = new Arena(Date.now, randomBytes(4).readUInt32LE())
const liveToken = process.env.LIVE_INGEST_TOKEN
const feed = process.env.LIVE_FEED_URL
if (feed && liveToken) throw new Error('Choose a single LIVE event source.')
const mode = liveToken || feed ? 'live' : process.env.ARENA_MODE === 'test' ? 'test' : 'demo'
const archive = history(
  arena,
  mode,
  process.env.ARENA_DB || (mode === 'live' ? 'arena.sqlite' : 'arena-' + mode + '.sqlite'),
)
arena.giftCombat = mode !== 'live' || process.env.LIVE_GIFT_COMBAT === 'enabled'
const operatorToken = process.env.OPERATOR_TOKEN || randomBytes(24).toString('hex')
const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '127.0.0.1'
const root = path.resolve(import.meta.dirname, '..')
const production = process.env.NODE_ENV === 'production'
if (mode === 'live') arena.ingest({ type: 'connection', online: false })

const sockets = new WebSocketServer({ noServer: true, maxPayload: 128 })
const actions: readonly Action[] = ['start', 'pause', 'reset', 'effects', 'new-series', 'auto', 'stop']
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
}
let lastState = ''
let lastHeartbeat = 0
let simulatedUser = 0
let simulate = false
let lastSimulation = 0

let giftsShown = 0
let giftLatency = 0
const roundTrips: number[] = []
const sent = new Map<number, { start: number; session: string; banner: ReturnType<Arena['giftBanner']> }>()
let received = 0,
  expired = 0,
  rejected = 0
function expire(now: number) {
  for (const [id, item] of sent) {
    if (now - item.start < 10000 && sent.size <= 4096) break
    sent.delete(id)
    expired++
  }
}
const adapter = process.env.LIVE_PROVIDER || 'bridge'
if (!['bridge', 'envelope'].includes(adapter)) throw Error('Unsupported LIVE_PROVIDER')
const decode = (input: unknown) =>
  providerEvent(input, adapter, (ms) => {
    diagnostics.sourceLag = ms
  })
const diagnostics = {
  adapter,
  sourceLag: null as number | null,
  joined: false,
  command: false,
  source: feed ? 'WebSocket' : liveToken ? 'HTTP' : 'Local',
  rate: 0,
  reconnects: 0,
  latency: 0,
  error: '',
  mapped: false,
  scene: false,
}
let events = 0
let requests = 0
let scenes = 0
const rendered = new Map<WebSocket, number>()
setInterval(() => {
  diagnostics.rate = events
  events = requests = 0
}, 1000).unref()

function receive(event: LiveEvent) {
  const started = performance.now()
  if (event.type === 'connection') {
    if (event.online) {
      if (!arena.online && lastHeartbeat) diagnostics.reconnects++
      lastHeartbeat = Date.now()
      if (diagnostics.error === 'Upstream disconnected') diagnostics.error = ''
    } else {
      diagnostics.error = 'Upstream disconnected'
      diagnostics.joined = diagnostics.command = diagnostics.mapped = false
    }
  } else {
    events++
  }
  const previous = arena.giftSequence
  arena.ingest(event)
  if (arena.commandResult === 'joined') diagnostics.joined = true
  if (arena.commandResult === 'executed') diagnostics.command = true
  if (arena.commandResult === 'rejected') rejected++
  if (event.type === 'gift' && previous !== arena.giftSequence) {
    if (Object.hasOwn(arena.gifts, event.giftId ?? 'small')) diagnostics.mapped = true
    received++
    sent.set(arena.giftSequence, { start: started, session: archive.id, banner: arena.giftBanner() })
    expire(started)
    const message = JSON.stringify({ gift: arena.giftBanner() })
    for (const socket of sockets.clients) {
      if (socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 1000000) socket.send(message)
    }
  }
  diagnostics.latency = Math.round((performance.now() - started) * 100) / 100
}

function currentState() {
  const { leaders, totals, recent, elapsed, ...frame } = arena.snapshot()
  const { hiddenNames, end, retention, ...options } = arena.options
  return {
    ...frame,
    mode,
    options,
    broadcast: archive.active ? 'active' : archive.ended ? 'ended' : 'ready',
    gifts: arena.gifts,
  }
}

function report() {
  const { leaders, totals, recent } = arena.snapshot()
  const sorted = [...roundTrips].sort((a, b) => a - b)
  const giftP95 = sorted[Math.ceil(sorted.length * 0.95) - 1] ?? null
  return {
    ...archive.report(),
    leaders,
    totals,
    recent,
    simulate,
    options: arena.options,
    diagnostics: {
      ...diagnostics,
      received,
      expired,
      rejected,
      queueDepth: sent.size,
      coverage: received ? Math.round((giftsShown * 1000) / received) / 10 : null,
      giftP50: sorted[Math.ceil(sorted.length / 2) - 1] ?? null,
      giftP95,
      giftsShown,
      giftLatency,
      online: arena.online,
      scene: scenes > 0,
      rendering: [...rendered.values()].some((t) => Date.now() - t < 8000),
      duplicates: arena.duplicates,
    },
    heartbeat: lastHeartbeat ? Math.floor((Date.now() - lastHeartbeat) / 1000) : null,
  }
}

function publish() {
  const snapshot = currentState()
  archive.save()
  const state = JSON.stringify(snapshot)
  if (state === lastState) return
  lastState = state
  const message = JSON.stringify({ state: snapshot })
  for (const socket of sockets.clients) {
    if (socket.bufferedAmount > 1_000_000) socket.terminate()
    else if (socket.readyState === WebSocket.OPEN) socket.send(message)
  }
}

async function json(req: IncomingMessage): Promise<unknown> {
  req.setEncoding('utf8')
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 8192) throw new RangeError('Payload too large')
  }
  return JSON.parse(body)
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const respond = (status: number, data: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(data))
  }
  if (req.method === 'GET' && url.pathname === '/api/session') {
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
    const localHost = ['127.0.0.1', 'localhost', '[::1]'].some(
      (name) => req.headers.host === name || req.headers.host === name + ':' + req.socket.localPort,
    )
    const localOperator =
      local &&
      localHost &&
      !req.headers.forwarded &&
      !req.headers['x-forwarded-for'] &&
      !process.env.OPERATOR_TOKEN
    return respond(200, { mode, token: localOperator ? operatorToken : undefined })
  }
  if (req.method === 'GET' && url.pathname === '/api/report') {
    if (req.headers.authorization !== 'Bearer ' + operatorToken)
      return respond(401, { error: 'Access denied' })
    return respond(200, report())
  }
  if (req.method === 'POST' && ['/api/action', '/api/simulate', '/api/live'].includes(url.pathname)) {
    const live = url.pathname === '/api/live'
    const token = live ? liveToken : operatorToken
    if (!token || req.headers.authorization !== 'Bearer ' + token)
      return respond(401, { error: 'Access denied' })
    if (live && ++requests > 500) return respond(429, { error: 'Event rate exceeded' })
    try {
      const body = (await json(req)) as Record<string, unknown> | null
      if (url.pathname === '/api/action') {
        if (body?.action === 'replay') {
          if (mode !== 'test') return respond(409, { error: 'Replay requires test mode' })
          if (!Array.isArray(body.events) || !body.events.length || body.events.length > 100)
            return respond(400, { error: 'Replay requires 1–100 events' })
          const batch = body.events.map(parseEvent)
          if (batch.some((event) => !event)) return respond(400, { error: 'Check replay event format' })
          for (const event of batch) if (event) receive(event)
        } else if (body?.action === 'begin') archive.start()
        else if (body?.action === 'end') {
          archive.end()
          simulate = false
        } else if (body?.action === 'import') {
          if (!archive.importPayouts(body.rows))
            return respond(400, { error: 'Check session IDs and payout amounts.' })
        } else if (body?.action === 'simulate' && mode === 'demo') simulate = !simulate
        else if (body?.action === 'settings') {
          if (!archive.settings(body.options))
            return respond(400, { error: 'Check the settings and choose distinct fighters.' })
        } else if (body?.action === 'payout') {
          if (!archive.payout(body.session, body.cents))
            return respond(400, { error: 'Choose a LIVE session and a valid payout.' })
        } else if (body?.action === 'configure') {
          if (!archive.configure(body.mapping)) return respond(400, { error: 'Invalid gift mapping' })
          diagnostics.mapped = false
        } else {
          if (!actions.includes(body?.action as Action)) return respond(400, { error: 'Unknown action' })
          if (archive.ended && (body?.action === 'start' || body?.action === 'auto')) archive.start()
          arena.action(body?.action as Action)
          if (body?.action === 'start' && arena.online && diagnostics.error.startsWith('Game loop stalled'))
            diagnostics.error = ''
          if (body?.action === 'stop') simulate = false
        }
        publish()
      } else {
        let event: LiveEvent | undefined
        if (live) {
          event = decode(body)
          if (event && event.type !== 'connection' && !arena.online) {
            return respond(503, { error: 'Send a healthy heartbeat before retrying events' })
          }
        } else {
          if (mode === 'live') return respond(409, { error: 'Simulation is disabled during LIVE broadcasts' })
          const team = body?.team
          const user = team === 'blue' ? 'Blue player' : 'Orange player'
          const id = randomUUID()
          if (team === 'blue' || team === 'orange') {
            if (body?.type === 'gift') event = parseEvent({ ...body, id, final: true, user })
            else if (body?.type === 'like') event = { type: 'like', id, user }
            else {
              const command = String(body?.type)
              if (!['comment', 'attack', 'shield', 'heal', 'charge', 'ultimate', 'dance'].includes(command))
                return respond(400, { error: 'Unknown command' })
              if (command !== 'comment') arena.ingest({ type: 'comment', id: randomUUID(), user, text: team })
              event = {
                type: 'comment',
                id,
                user: command === 'comment' ? 'Viewer-' + ++simulatedUser : user,
                text: command === 'comment' ? team : command,
              }
            }
          }
        }
        if (!event) return respond(400, { error: 'Invalid event' })
        receive(event)
      }
      return respond(200, { state: currentState() })
    } catch (error) {
      if (error instanceof RangeError) return respond(413, { error: 'Payload too large' })
      if (error instanceof SyntaxError) return respond(400, { error: 'Invalid JSON body' })
      diagnostics.error = 'Storage or processing error'
      return respond(500, { error: diagnostics.error })
    }
  }
  if (url.pathname.startsWith('/api/')) return respond(404, { error: 'Route not found' })
  if (!production) {
    return vite?.middlewares(req, res, () => respond(404, { error: 'Route not found' }))
  }
  const dist = path.join(root, 'dist')
  const file = path.resolve(
    dist,
    '.' + (['/', '/scene', '/dashboard'].includes(url.pathname) ? '/index.html' : url.pathname),
  )
  if (!file.startsWith(dist + path.sep)) return respond(404, { error: 'File not found' })
  try {
    if (!(await stat(file)).isFile()) return respond(404, { error: 'File not found' })
  } catch {
    return respond(404, { error: 'File not found' })
  }
  res.writeHead(200, { 'Content-Type': mime[path.extname(file)] ?? 'application/octet-stream' })
  createReadStream(file).pipe(res)
})

const vite = production
  ? undefined
  : await createVite({
      root,
      appType: 'spa',
      server: {
        fs: { deny: ['**/*.sqlite*', '**/.env*', '**/.git/**', '**/*.{crt,pem}'] },
        middlewareMode: true,
        hmr: { server },
      },
    })
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/events' && req.url !== '/events?scene') {
    if (production) socket.destroy()
    return
  }
  sockets.handleUpgrade(req, socket, head, (client) => {
    if (req.url === '/events?scene') {
      scenes++
      client.once('close', () => {
        rendered.delete(client)
        scenes--
      })
    }
    client.on('message', (data) => {
      if (req.url !== '/events?scene') return
      if (data.toString() === 'frame') {
        rendered.set(client, Date.now())
        return
      }
      const id = Number(data.toString())
      const start = sent.get(id)
      if (start !== undefined) {
        giftLatency = Math.round(performance.now() - start.start)
        roundTrips.push(giftLatency)
        if (roundTrips.length > 1000) roundTrips.shift()
        archive.acknowledge(start.session)
        giftsShown++
        sent.delete(id)
      }
    })
    client.on('error', () => client.terminate())
    client.send(JSON.stringify({ state: currentState() }))
    if (req.url === '/events?scene') {
      expire(performance.now())
      for (const entry of sent.values())
        if (entry.session === archive.id) client.send(JSON.stringify({ gift: entry.banner }))
    }
  })
})

if (feed) connectFeed(feed, receive, decode)
let lastTick = Date.now()
setInterval(() => {
  const now = Date.now()
  if (now - lastTick > 5000 && arena.phase !== 'idle') {
    arena.suspend()
    diagnostics.error = 'Game loop stalled. Resume after checking the feed.'
  }
  lastTick = now
  expire(performance.now())
  if (archive.expired(now) || (arena.options.end && arena.options.end <= now)) {
    archive.end()
    simulate = false
    archive.settings({ ...arena.options, end: 0 })
  }
  if (mode === 'live' && arena.online && Date.now() - lastHeartbeat > 15_000) {
    receive({ type: 'connection', online: false })
  }
  if (simulate && arena.phase === 'running' && Date.now() - lastSimulation >= 1700) {
    lastSimulation = Date.now()
    const user = 'Bot ' + (1 + Math.floor(Math.random() * 12))
    const team = Math.random() < 0.5 ? 'blue' : 'orange'
    receive({ type: 'comment', user, id: randomUUID(), text: team })
    if (Math.random() < 0.2) {
      const keys = Object.keys(arena.gifts)
      receive({
        type: 'gift',
        user,
        id: randomUUID(),
        team,
        final: true,
        giftId: keys[Math.floor(Math.random() * keys.length)],
      })
    } else {
      const text = ['attack', 'shield', 'heal', 'charge', 'ultimate'][Math.floor(Math.random() * 5)]
      receive({ type: 'comment', user, id: randomUUID(), text })
    }
  }
  publish()
}, 100).unref()

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    archive.close()
    process.exit(0)
  })

server.listen(port, host, () => {
  const address = server.address()
  console.log(
    'Robot Arena · http://' + host + ':' + (typeof address === 'object' && address ? address.port : port),
  )
})
