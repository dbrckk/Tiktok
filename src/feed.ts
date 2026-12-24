import { WebSocket } from 'ws'
import { parseEvent, type LiveEvent } from './game.ts'

// A provider must report LIVE health explicitly. Opening the socket alone
// cannot establish whether the upstream room is still connected.
export function connectFeed(
  address: string,
  receive: (event: LiveEvent) => void,
  decode: typeof parseEvent = parseEvent,
) {
  const url = new URL(address)
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'wss:' && !(local && url.protocol === 'ws:')) {
    throw new Error('Use WSS or a local WebSocket provider.')
  }
  let backoff = 1000
  function open() {
    const key = process.env.FEED_TOKEN
    const socket = new WebSocket(url, {
      headers: key ? { Authorization: 'Bearer ' + key } : {},
      handshakeTimeout: 10000,
      maxPayload: 8192,
    })
    let watchdog: NodeJS.Timeout
    function armWatchdog() {
      clearTimeout(watchdog)
      watchdog = setTimeout(() => socket.terminate(), 16000)
    }
    socket.on('open', armWatchdog)
    socket.on('message', (data) => {
      let body: unknown
      try {
        body = JSON.parse(data.toString())
      } catch {
        return
      }
      const event = decode(body)
      if (!event) return
      if (event.type === 'connection') {
        backoff = 1000
        armWatchdog()
      }
      receive(event)
    })
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      clearTimeout(watchdog)
      receive({ type: 'connection', online: false })
      setTimeout(open, backoff)
      backoff = Math.min(30000, backoff * 2)
    })
  }
  open()
}
