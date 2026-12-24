import { parseEvent } from './game.ts'

export function providerEvent(input: unknown, adapter: string, lag: (ms: number) => void) {
  if (!input || typeof input !== 'object') return
  const body = input as Record<string, unknown>
  let event = parseEvent(input)
  if (adapter === 'envelope' && event?.type !== 'connection') {
    if (!body.data || typeof body.data !== 'object') return
    const data = body.data as Record<string, unknown>
    const user = data.uniqueId
    const id = data.msgId
    if (body.event === 'gift') {
      const streak = data.giftType === 1
      if (streak && typeof data.repeatEnd !== 'boolean') return
      if (typeof data.giftId !== 'string' && !Number.isSafeInteger(data.giftId)) return
      event = parseEvent({
        type: 'gift',
        id: streak ? data.groupId : id,
        user,
        team: data.team,
        giftId: String(data.giftId),
        quantity: data.repeatCount,
        final: !streak || data.repeatEnd,
        value: data.value,
      })
    } else if (body.event === 'chat' || body.event === 'like') {
      event = parseEvent({ type: body.event === 'chat' ? 'comment' : 'like', id, user, text: data.comment })
    } else return
  }
  if (event && typeof body.sentAt === 'number' && Number.isSafeInteger(body.sentAt))
    lag(Date.now() - body.sentAt)
  return event
}
