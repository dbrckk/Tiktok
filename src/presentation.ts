import type { Arena, Team } from './game.ts'

type Gift = ReturnType<Arena['giftBanner']>
const symbols: Record<string, string> = {
  legendary: '♛',
  ultimate: '⚡',
  shield: '⬡',
  transform: '◆',
  special: '✶',
  celebrate: '★',
}
export function presenter(
  host: HTMLElement,
  socket: WebSocket,
  scene: boolean,
  effect: (team: Team) => void,
) {
  const lanes = [document.createElement('div'), document.createElement('div')]
  host.replaceChildren(...lanes)
  let closed = false
  const queues: Gift[][] = [[], []]
  const running = [false, false]
  function refresh() {
    host.hidden = !lanes.some((row) => row.textContent)
    host.dataset.move = lanes[0].textContent ? 'legendary' : 'regular'
  }
  function pump(index: number) {
    const queue = queues[index],
      row = lanes[index]
    if (closed || running[index] || !queue.length) return
    running[index] = true
    requestAnimationFrame(() => {
      if (closed) return
      const group = queue.splice(0)
      const first = group[0]
      const same = group.every(
        (g) => g.name === first.name && g.giftId === first.giftId && g.move === first.move,
      )
      const quantity = group.reduce((sum, g) => sum + g.quantity, 0)
      const icon = symbols[first.tier] ?? '✦'
      const label = first.move === 'visual' ? 'visual only' : first.move
      row.textContent = same
        ? icon + ' ' + first.name + ' · ' + quantity + '× ' + first.giftId.slice(0, 20) + ' · ' + label
        : icon +
          ' ' +
          first.name +
          ' + ' +
          (group.length - 1) +
          ' more · ' +
          quantity +
          (index === 0 ? ' legendary gifts' : ' gifts')
      row.dataset.count = String(group.length)
      row.dataset.tier = first.tier
      refresh()
      if (first.effects) effect(first.team)
      requestAnimationFrame(() => {
        if (closed) return
        if (
          scene &&
          socket.readyState === WebSocket.OPEN &&
          !document.hidden &&
          row.getClientRects().length
        ) {
          for (const gift of group) socket.send(String(gift.id))
        }
        // Under load combine incoming items into the current visible tally.
        let total = quantity,
          events = group.length
        const until = performance.now() + 1800
        function accumulate() {
          if (closed) return
          if (performance.now() >= until && !queue.length) {
            row.textContent = ''
            refresh()
            running[index] = false
            return
          }
          if (performance.now() >= until) {
            running[index] = false
            pump(index)
            return
          }
          const batch = queue.splice(0)
          if (batch.length) {
            total += batch.reduce((n, g) => n + g.quantity, 0)
            events += batch.length
            row.dataset.count = String(events)
            row.textContent =
              icon +
              ' ' +
              first.name +
              ' + ' +
              (events - 1) +
              ' more · ' +
              total +
              (index === 0 ? ' legendary gifts' : ' gifts')
            requestAnimationFrame(() => {
              if (
                !closed &&
                scene &&
                socket.readyState === WebSocket.OPEN &&
                !document.hidden &&
                row.getClientRects().length
              )
                for (const gift of batch) socket.send(String(gift.id))
            })
          }
          setTimeout(accumulate, 90)
        }
        accumulate()
      })
    })
  }
  return {
    add(gift: Gift) {
      const index = gift.tier === 'legendary' ? 0 : 1
      if (queues[index].length < 4096) queues[index].push(gift)
      pump(index)
    },
    close() {
      closed = true
      host.hidden = true
    },
  }
}
