import { defaults, hazards, type Options } from './options.ts'
export type Team = 'blue' | 'orange'
export type Move =
  | 'attack'
  | 'shield'
  | 'heal'
  | 'special'
  | 'ultimate'
  | 'charge'
  | 'dance'
  | 'transform'
  | 'celebrate'
  | 'legendary'
  | 'dodge'
export type Action = 'start' | 'pause' | 'reset' | 'effects' | 'new-series' | 'auto' | 'stop'
export type LiveEvent =
  | { type: 'connection'; online: boolean }
  | { type: 'comment'; id: string; user: string; text: string }
  | { type: 'like'; id: string; user: string }
  | {
      type: 'gift'
      id: string
      team: Team
      final: boolean
      user?: string
      giftId?: string
      quantity?: number
      value?: number
    }
type Phase = 'idle' | 'waiting' | 'countdown' | 'running' | 'finished'
type Result = Team | 'tie'
export type Battle = { round: number; winner: Result; blue: number; orange: number; champion: Team | null }
const zero = () => ({ blue: 0, orange: 0 })
const opponent = (team: Team) => (team === 'blue' ? 'orange' : 'blue')
export const giftMoves = ['special', 'shield', 'ultimate', 'transform', 'celebrate', 'legendary'] as const
export type GiftMap = Record<string, (typeof giftMoves)[number]>
export const defaultGifts: GiftMap = {
  small: 'special',
  medium: 'shield',
  large: 'ultimate',
  premium: 'transform',
  event: 'celebrate',
  legendary: 'legendary',
}

export type Hit = { id: number; team: Team; move: Move; amount: number; critical: boolean }
export class Arena {
  options: Options = { ...defaults }
  private format = 0
  private finalists: number[] = []
  private bracket = 0
  private maxHP = { blue: 1000, orange: 1000 }
  private breakLeft = 0
  private lastBreak = -1
  private get cooperative() {
    return this.format === 1 || this.format === 2
  }
  private get bossPhase() {
    return this.hp.orange > 3300 ? 1 : this.hp.orange > 1600 ? 2 : 3
  }
  private pair() {
    if (this.format === 3)
      return this.bracket === 2 ? this.finalists.slice(0, 2) : [2 * this.bracket, 2 * this.bracket + 1]
    let blue = this.options.blue < 0 ? (this.seriesIndex % 2) * 2 : this.options.blue
    let orange = this.options.orange < 0 ? (this.seriesIndex % 2) * 2 + 1 : this.options.orange
    if (blue === orange) {
      if (this.options.blue < 0) blue = (orange + 1) % 4
      else orange = (blue + 1) % 4
    }
    if (this.format === 1) orange = 4
    if (this.format === 2) orange = (blue + 1 + ((this.round - 1) % 3)) % 4
    return [blue, orange]
  }
  private chooseFormat(format: number) {
    this.format = format
    this.bracket = 0
    this.finalists = []
    this.series = zero()
    this.streak = zero()
    this.round = 1
  }
  private duration = 60000
  private seed = 1
  private index = 0
  private seriesIndex = 0
  private hazard = 0
  private queueRevision = 0
  private overtime = false
  private finishedElapsed = 0
  private energy = zero()
  private streak = zero()
  private hits: Hit[] = []
  private notices: { id: number; text: string; gift?: Team }[] = []
  private contributions = new Map<string, number>()
  private mvp = ''
  private supporter = ''
  commandResult: 'ignored' | 'rejected' | 'joined' | 'executed' = 'ignored'
  private crowd = 0
  private boost = 0
  private damage = 0
  private decision = ''
  private challenge() {
    if (!this.options.challenges || (this.index + 1) % 3) return null
    const type = Math.floor(this.index / 3) % 3
    return {
      name: ['Team up', 'Stay alive', 'Deal damage'][type],
      target: [5, 20, 500][type],
      value: [this.votes.size, Math.floor(this.elapsed / 1000), this.damage][type],
    }
  }
  giftSequence = 0
  private lastGift = {
    tier: 'visual',
    team: 'blue' as Team,
    move: 'visual',
    giftId: '',
    name: '',
    quantity: 1,
  }
  giftBanner() {
    return { ...this.lastGift, id: this.giftSequence, effects: this.effects }
  }
  duplicates = 0
  recordEvent?: (event: Exclude<LiveEvent, { type: 'connection' }>, move?: Move) => boolean

  configure(options: Options) {
    const changed = this.options.format !== options.format
    this.options = { ...defaults, ...options }
    if (this.stage === 'idle') {
      if (changed || (!this.index && !this.winner && this.round === 1)) this.chooseFormat(options.format)
      this.setHealth()
    }
    this.recent = []
    this.queueRevision++
    this.notices = []
    this.supporter = ''
  }

  private name(user: string) {
    const hidden = this.options.hiddenNames
      .toLowerCase()
      .split(',')
      .map((name) => name.trim())
    return hidden.includes(user.toLowerCase()) || !/^[a-z0-9_. -]+$/i.test(user)
      ? 'Player'
      : user.slice(0, 20)
  }

  private notice(text: string, gift?: Team) {
    this.notices.push({ id: ++this.sequence, text, gift })
    if (this.notices.length > 32) this.notices.shift()
    this.recent.unshift(text)
    this.recent.length = Math.min(this.recent.length, 5)
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  get elapsed() {
    if (this.stage === 'finished') return this.finishedElapsed
    if (this.stage !== 'running') return 0
    return this.overtime ? this.duration + 15000 - this.remaining : this.duration - this.remaining
  }

  private get eventTime() {
    return this.elapsed - this.duration / 2
  }

  private get activeEvent() {
    return this.stage === 'running' && this.eventTime >= 0 && this.eventTime < 5000
      ? hazards[this.hazard]
      : ''
  }

  checkpoint() {
    if (this.stage === 'running') this.tick()
    const {
      stage,
      paused,
      auto,
      remaining,
      nextHit,
      hp,
      shield,
      giftReady,
      round,
      series,
      winner,
      champion,
      effects,
      sequence,
      duration,
      seed,
      index,
      seriesIndex,
      hazard,
      overtime,
      energy,
      streak,
      mvp,
      finishedElapsed,
      format,
      finalists,
      bracket,
      maxHP,
      breakLeft,
      lastBreak,
    } = this
    return {
      stage,
      paused,
      auto,
      remaining,
      nextHit,
      hp,
      shield,
      giftReady,
      round,
      series,
      winner,
      champion,
      effects,
      sequence,
      duration,
      seed,
      index,
      seriesIndex,
      hazard,
      overtime,
      energy,
      streak,
      mvp,
      finishedElapsed,
      format,
      finalists,
      bracket,
      maxHP,
      breakLeft,
      lastBreak,
      crowd: this.crowd,
      boost: this.boost,
      damage: this.damage,
      decision: this.decision,
      totals: { ...this.totals },
      votes: [...this.votes],
      cooldown: [...this.cooldown],
      contributions: [...this.contributions],
      seen: [...this.seen],
    }
  }

  restore(data: ReturnType<Arena['checkpoint']>) {
    const { votes, cooldown, contributions, seen, ...fields } = data
    Object.assign(this, fields)
    this.votes = new Map(votes)
    this.counts = zero()
    for (const team of this.votes.values()) this.counts[team]++
    this.cooldown = new Map(cooldown)
    this.contributions = new Map(contributions)
    this.seen = new Set(seen)
    this.paused = data.stage !== 'idle' && (data.stage !== 'finished' || data.auto)
    this.last = this.now()
  }

  private stage: Phase = 'idle'
  private paused = false
  private auto = false
  private remaining = 60000
  private last: number
  private now: () => number
  private nextHit = 1000
  private votes = new Map<string, Team>()
  private cooldown = new Map<string, number>()
  private seen = new Set<string>()
  private counts = zero()
  private hp = { blue: 1000, orange: 1000 }
  private shield = zero()
  private giftReady = zero()
  private round = 1
  private series = zero()
  private winner: Result | null = null
  private champion: Team | null = null
  private effects = true
  private sequence = 0
  private hit: Hit | null = null
  private activity = new Map<string, number>()
  private leaders: string[] = []
  private totals = { comments: 0, likes: 0, gifts: 0, battles: 0 }
  private recent: string[] = []
  online = true
  giftCombat = false
  gifts = { ...defaultGifts }
  onStart?: () => void
  reward?: (user: string) => { points: number; returning: boolean } | undefined
  matchInfo() {
    return {
      format: this.format,
      pair: this.pair(),
      players: this.votes.size,
      stage: this.options.stage < 0 ? this.index % 3 : this.options.stage,
    }
  }

  *winningPlayers() {
    for (const [user, team] of this.votes) if (team === this.winner) yield user
  }

  onBattle?: (battle: Battle) => void

  constructor(now = Date.now, seed = 42) {
    this.seed = seed
    this.now = now
    this.last = now()
  }

  beginSession() {
    this.tick()
    this.auto = false
    this.chooseFormat(this.options.format)
    this.clearRound()
    this.crowd = 0
    this.activity.clear()
    this.leaders = []
    this.recent = []
    this.totals = { comments: 0, likes: 0, gifts: 0, battles: 0 }
    this.index = this.seriesIndex = 0
    this.lastBreak = -1
    this.duplicates = 0
  }

  get phase() {
    return (this.paused || !this.online) && this.stage !== 'idle' ? 'paused' : this.stage
  }

  private setHealth() {
    const enemy = this.format === 1 ? 5000 : this.format === 2 ? 400 + this.round * 100 : 1000
    this.maxHP = { blue: 1000, orange: enemy }
    this.hp = { ...this.maxHP }
    this.duration = this.format === 1 ? 90000 : this.format === 2 ? 30000 : this.options.duration * 1000
    this.remaining = this.duration
  }

  private clearRound() {
    this.boost = 0
    this.damage = 0
    this.decision = ''
    this.votes.clear()
    this.counts = zero()
    this.cooldown.clear()
    this.setHealth()
    this.breakLeft = 0
    this.shield = zero()
    this.giftReady = zero()
    this.nextHit = 1000
    this.winner = null
    this.hit = null

    this.overtime = false
    this.energy = zero()
    this.hits = []
    this.notices = []
    this.queueRevision++
    this.supporter = ''
    this.contributions.clear()
    this.mvp = ''
    this.hazard = Math.floor(this.random() * hazards.length)
    this.stage = 'idle'
    this.paused = false
  }

  private advanceRound() {
    if (this.winner) this.index++
    if (this.champion) {
      this.seriesIndex++
      this.champion = null
      this.chooseFormat(this.options.rotate ? (this.format + 1) % 4 : this.options.format)
    } else if (this.winner) {
      if (this.format === 3 && this.winner !== 'tie') this.bracket++
      if (this.format !== 2 || this.winner === 'blue') this.round++
    }
    this.clearRound()
    if (this.auto) {
      this.stage = 'waiting'
      this.remaining = 10000
      if (
        this.options.breakEvery &&
        this.index &&
        this.index % this.options.breakEvery === 0 &&
        this.lastBreak !== this.index
      ) {
        this.lastBreak = this.index
        this.breakLeft = this.options.breakSeconds * 1000
      }
    }
  }

  private finish(decision = 'Time limit') {
    this.decision = decision
    const { blue, orange } = this.hp
    const result = this.cooperative
      ? !orange && blue
        ? 'blue'
        : 'orange'
      : blue === orange
        ? 'tie'
        : blue > orange
          ? 'blue'
          : 'orange'
    this.finishedElapsed = this.elapsed
    this.stage = 'finished'
    this.winner = result
    if (result !== 'tie') {
      this.series[result]++
      if (this.format === 3) {
        if (this.bracket === 2) this.champion = result
        else this.finalists.push(this.pair()[result === 'blue' ? 0 : 1])
      } else if (
        this.format === 1 ||
        (this.format === 2 ? result === 'orange' || this.round === 5 : this.series[result] === 3)
      ) {
        this.champion = result
      }
    }
    this.remaining = this.auto ? (this.champion ? 10000 : 5000) : 0
    if (result !== 'tie') {
      this.streak[result]++
      this.streak[opponent(result)] = 0
    }
    this.totals.battles++
    this.onBattle?.({ round: this.round, winner: result, blue, orange, champion: this.champion })
  }

  private strike(team: Team, move: Move, power: number, critical = false) {
    const target = opponent(team)
    let amount = 0
    if (move === 'charge') {
      amount = Math.min(100 - this.energy[team], this.activeEvent === 'Energy rush' ? 50 : 25)
      this.energy[team] += amount
    } else if (['transform', 'celebrate', 'legendary', 'dance', 'dodge'].includes(move)) {
      amount = 0
    } else if (move === 'shield') this.shield[team] = Math.max(this.shield[team], power)
    else if (move === 'heal') {
      amount = Math.min(this.maxHP[team] - this.hp[team], power)
      this.hp[team] += amount
    } else if (!this.shield[target]) {
      if (team === 'blue' && this.format === 1 && move === 'ultimate') power *= 4
      amount = Math.min(
        this.hp[target],
        Math.round(
          (power *
            (this.boost > 0 && (!this.cooperative || team === 'blue') ? 1.5 : 1) *
            this.options.power) /
            100,
        ) * (this.activeEvent === 'Double damage' ? 2 : 1),
      )
      this.hp[target] -= amount
      if (!this.cooperative || team === 'blue') this.damage += amount
    }
    this.hit = { id: ++this.sequence, team, move, amount, critical }
    this.hits.push(this.hit)
    if (this.hits.length > 32) this.hits.shift()
    if (this.stage === 'running' && (!this.hp[target] || (this.overtime && this.hp.blue !== this.hp.orange)))
      this.finish(move)
  }

  suspend() {
    this.last = this.now()
    this.paused = true
  }

  tick() {
    const time = this.now()
    let delta = Math.max(0, time - this.last)
    this.last = time
    if (this.paused || !this.online) return
    while (delta > 0 && this.stage !== 'idle') {
      if (this.breakLeft) {
        const wait = Math.min(this.breakLeft, delta)
        this.breakLeft -= wait
        delta -= wait
        continue
      }
      if (this.stage === 'finished' && !this.auto) return
      const step = Math.min(delta, this.remaining, this.stage === 'running' ? this.nextHit : Infinity)
      delta -= step
      this.remaining -= step
      if (this.stage === 'running') {
        this.boost = Math.max(0, this.boost - step)
        this.nextHit -= step
        for (const team of ['blue', 'orange'] as const) {
          this.shield[team] = Math.max(0, this.shield[team] - step)
        }
        if (!this.nextHit) {
          this.nextHit = 1000
          if (!this.overtime) {
            if (this.eventTime === 0) {
              if (this.activeEvent === 'Meteor shower') {
                for (const team of ['blue', 'orange'] as const)
                  this.hp[team] = Math.max(0, this.hp[team] - 45)
                if (!this.hp.blue || !this.hp.orange) {
                  this.finish('Meteor shower')
                  continue
                }
              }
              if (this.activeEvent === 'Shield overload') this.shield = { blue: 4000, orange: 4000 }
            }
            const turn = this.elapsed / 1000
            const team = (turn + this.index) % 2 ? 'blue' : 'orange'
            const variation = this.random()
            const critical = variation < 0.1
            this.energy[team] = Math.min(
              100,
              this.energy[team] + (this.activeEvent === 'Energy rush' ? 10 : 3),
            )
            if (variation > 0.95) this.strike(team, 'dodge', 0)
            else {
              const bonus = Math.min(5, this.counts[team])
              let power = this.remaining < 10000 ? 38 : 23
              const scale = Math.min(20, this.counts.blue)
              if (this.format === 1)
                power = team === 'blue' ? 84 : 11 + this.bossPhase * 4 + Math.floor(scale / 3)
              if (this.format === 2)
                power = team === 'blue' ? 40 : 18 + this.round * 7 + Math.floor(scale / 2)
              this.strike(team, 'attack', power + bonus + (critical ? 9 : 0), critical)
            }
          }
        }
        if (this.stage === 'running' && !this.remaining) {
          if (!this.cooperative && !this.overtime && this.hp.blue === this.hp.orange) {
            this.overtime = true
            this.remaining = 15000
            this.shield = zero()
          } else this.finish()
        }
      } else if (!this.remaining) {
        if (this.stage === 'finished') this.advanceRound()
        else if (this.stage === 'waiting') {
          this.stage = 'countdown'
          this.remaining = 3000
        } else {
          this.stage = 'running'
          this.remaining = this.duration
        }
      }
    }
  }

  action(action: Action) {
    this.tick()
    switch (action) {
      case 'effects':
        this.effects = !this.effects
        break
      case 'auto':
        if (!this.auto) this.onStart?.()
        this.auto = !this.auto
        if (this.stage === 'finished') this.remaining = this.auto ? (this.champion ? 10000 : 5000) : 0
        if (this.stage === 'idle' && this.auto) this.advanceRound()
        break
      case 'pause':
        if (this.stage !== 'idle') this.paused = true
        break
      case 'stop':
        this.auto = false
        if (this.winner) this.remaining = 0
        else this.clearRound()
        this.paused = false
        break
      case 'reset':
        if (!this.winner) {
          this.clearRound()
          if (this.auto) this.advanceRound()
        }
        break
      case 'new-series':
        if (this.champion) this.advanceRound()
        break
      case 'start':
        if (!this.online) return
        this.onStart?.()
        if (this.paused) this.paused = false
        else if (!this.champion && (this.stage === 'idle' || this.winner)) {
          this.advanceRound()
          if (!this.auto) this.stage = 'running'
        }
    }
  }

  ingest(event: LiveEvent): Team | undefined {
    this.commandResult =
      event.type === 'comment' &&
      /^(join|blue|orange|attack|shield|charge|heal|ultimate)$/i.test(event.text.trim())
        ? 'rejected'
        : 'ignored'
    this.tick()
    if (event.type === 'connection') {
      this.online = event.online
      return
    }
    if (this.cooperative && event.type === 'gift') event = { ...event, team: 'blue' }
    if (!this.online || (event.type === 'gift' && !event.final)) return
    const key = event.type + ':' + event.id
    let move: Move | undefined
    if (
      event.type === 'gift' &&
      this.phase === 'running' &&
      this.giftCombat &&
      this.elapsed >= this.giftReady[event.team]
    ) {
      const id = event.giftId ?? 'small'
      if (Object.hasOwn(this.gifts, id)) move = this.gifts[id]
    }
    if (this.seen.has(key) || this.recordEvent?.(event, move) === false) {
      this.duplicates++
      return
    }
    this.seen.add(key)
    if (this.seen.size > 20000) this.seen.delete(this.seen.values().next().value!)
    const user = event.user ?? 'Supporter'
    if (this.activity.size < 5000 || this.activity.has(user))
      this.activity.set(user, (this.activity.get(user) ?? 0) + 1)
    if (this.activity.has(user)) {
      this.leaders = [...new Set([...this.leaders, user])]
        .sort((a, b) => this.activity.get(b)! - this.activity.get(a)!)
        .slice(0, 5)
    }
    if (event.type === 'like') this.totals.likes++
    if (event.type === 'comment') this.totals.comments++
    if (event.type === 'gift') this.totals.gifts += event.quantity ?? 1
    let text = event.type === 'comment' ? event.text.trim().toLowerCase() : ''
    if (this.cooperative && ['join', 'orange', 'blue'].includes(text)) text = 'blue'
    const name = this.name(user)
    if (event.type === 'gift') {
      this.supporter = name + ' · ' + (event.quantity ?? 1) + '× ' + event.team + ' gift'
      this.giftSequence++
      const mapped = Object.hasOwn(this.gifts, event.giftId ?? 'small')
        ? this.gifts[event.giftId ?? 'small']
        : undefined
      const cosmetic = mapped === 'legendary' || mapped === 'transform' || mapped === 'celebrate'
      this.lastGift = {
        name,
        team: event.team,
        tier: mapped ?? 'visual',
        move: move ?? (cosmetic ? mapped : 'visual'),
        quantity: event.quantity ?? 1,
        giftId: event.giftId ?? 'small',
      }
      this.recent.unshift(this.supporter)
      this.recent.length = Math.min(this.recent.length, 5)
    }
    if (event.type === 'like') {
      this.notice(name + ' · liked')
      return
    }
    if (this.phase === 'paused') return
    if (text === 'help') {
      this.notice(this.cooperative ? 'Type join, then attack or charge' : 'Type blue or orange, then attack')
      return
    }
    if (text === 'dance' && this.stage !== 'running') {
      this.strike(this.votes.get(user) ?? 'blue', 'dance', 0)
      this.notice(name + ' · dance')
      return
    }
    if (this.stage === 'idle' || this.stage === 'finished' || this.breakLeft) return
    if (event.type === 'comment' && (text === 'blue' || text === 'orange')) {
      if (!this.votes.has(user) && this.votes.size >= 10000) return
      const fresh = !this.votes.has(user)
      const old = this.votes.get(user)
      if (old) this.counts[old]--
      this.counts[text]++
      this.votes.set(user, text)
      this.commandResult = 'joined'
      const profile = fresh ? this.reward?.(user) : undefined
      const level = profile ? 1 + Math.floor(profile.points / 25) : 1
      const title = level >= 10 ? 'Legend' : level >= 4 ? 'Veteran' : 'Pilot'
      const rank = level > 1 ? title + ' Lv ' + level + ' · ' : ''
      this.notice((profile?.returning ? 'Welcome back · ' : '') + rank + name + ' joined ' + text)
      if (fresh && this.votes.size % 10 === 0) this.notice(this.votes.size + ' players!')
      return
    }
    if (this.stage !== 'running') return
    const elapsed = this.elapsed
    if (event.type === 'gift') {
      const team = event.team
      if (!move && !this.giftCombat && this.effects && this.elapsed >= this.giftReady[team]) {
        const cosmetic = this.lastGift.move
        if (cosmetic === 'legendary' || cosmetic === 'transform' || cosmetic === 'celebrate') {
          this.giftReady[team] = elapsed + 3000
          this.strike(team, cosmetic, 0)
        }
      }
      if (move) {
        this.giftReady[team] = elapsed + 3000
        this.strike(team, move, move === 'ultimate' ? 100 : move === 'shield' ? 4000 : 45)
      }
      return this.effects ? team : undefined
    }
    const team = this.votes.get(user)
    if (!team || !['attack', 'heal', 'shield', 'charge', 'ultimate'].includes(text)) return
    const wait = (this.cooldown.get(user) ?? 0) - elapsed
    if (wait > 0) {
      this.notice(name + ' · ready in ' + Math.ceil(wait / 1000) + 's')
      return
    }
    if (text === 'ultimate') {
      if (this.energy[team] < 100) {
        this.notice(name + ' · charge to 100')
        return
      }
      this.energy[team] = 0
    }
    this.commandResult = 'executed'
    if (++this.crowd === 100) {
      this.crowd = 0
      this.boost += 5000
      this.notice('Crowd surge · +50% damage')
    }
    this.cooldown.set(user, elapsed + 5000)
    const previousBest = this.contributions.get(this.mvp) ?? 0
    const points = (this.contributions.get(user) ?? 0) + 1
    this.contributions.set(user, points)
    if (points > previousBest) this.mvp = user
    const profile = this.reward?.(user)
    this.notice(
      name +
        ' · ' +
        text +
        (profile && profile.points % 25 === 0 ? ' · Level ' + (1 + profile.points / 25) : ''),
    )
    this.strike(
      team,
      text as Move,
      text === 'ultimate' ? 100 : text === 'attack' ? 18 : text === 'heal' ? 12 : 1600,
    )
  }

  snapshot() {
    this.tick()
    return {
      format: this.format,
      pair: this.pair(),
      cooldownSeconds: {
        blue: Math.ceil(Math.max(0, this.giftReady.blue - this.elapsed) / 1000),
        orange: Math.ceil(Math.max(0, this.giftReady.orange - this.elapsed) / 1000),
      },
      crowd: this.crowd,
      boostSeconds: Math.ceil(this.boost / 1000),
      challenge: this.challenge(),
      decision: this.decision,
      bracket: this.bracket,
      maxHP: { ...this.maxHP },
      bossPhase: this.bossPhase,
      breakSeconds: Math.ceil(this.breakLeft / 1000),
      phase: this.phase,
      round: this.round,
      online: this.online,
      effects: this.effects,
      seconds: Math.ceil(this.remaining / 1000),
      ...this.counts,
      winner: this.winner,
      series: { ...this.series },
      champion: this.champion,
      hp: { ...this.hp },
      shield: { blue: !!this.shield.blue, orange: !!this.shield.orange },
      auto: this.auto,
      hit: this.hit,
      recent: [...this.recent],
      totals: { ...this.totals },
      leaders: this.leaders.map((name) => this.name(name) + ' · ' + this.activity.get(name)),
      giftCombat: this.giftCombat,
      energy: { ...this.energy },
      streak: { ...this.streak },
      overtime: this.overtime,
      queueRevision: this.queueRevision,
      hits: [...this.hits],
      notices: [...this.notices],
      supporter: this.supporter,
      mvp: this.mvp ? this.name(this.mvp) : '',
      arenaEvent: this.activeEvent,
      warning:
        this.stage === 'running' && this.eventTime >= -3000 && this.eventTime < 0 ? hazards[this.hazard] : '',
      rotation: this.seriesIndex,
      arenaIndex: this.index,
      elapsed: this.elapsed,
    } as const
  }
}

export function parseEvent(value: unknown): LiveEvent | undefined {
  if (!value || typeof value !== 'object') return
  const e = value as Record<string, unknown>
  const valid = (item: unknown): item is string =>
    typeof item === 'string' && item.trim().length > 0 && item.length <= 256
  if (e.type === 'connection' && typeof e.online === 'boolean') return { type: e.type, online: e.online }
  if (!valid(e.id)) return
  if (e.type === 'like' && valid(e.user)) return { type: 'like', id: e.id, user: e.user }
  if (e.type === 'comment' && valid(e.user) && valid(e.text))
    return { type: e.type, id: e.id, user: e.user, text: e.text }
  if (
    e.type === 'gift' &&
    e.giftId !== undefined &&
    (typeof e.giftId !== 'string' || !/^[\w-]{1,64}$/.test(e.giftId))
  )
    return
  if (e.type === 'gift' && (e.team === 'blue' || e.team === 'orange') && typeof e.final === 'boolean') {
    return {
      type: e.type,
      id: e.id,
      team: e.team,
      final: e.final,
      quantity:
        typeof e.quantity === 'number' &&
        Number.isSafeInteger(e.quantity) &&
        e.quantity > 0 &&
        e.quantity <= 100000
          ? e.quantity
          : 1,
      value: typeof e.value === 'number' && Number.isFinite(e.value) && e.value >= 0 ? e.value : undefined,
      user: valid(e.user) ? e.user : undefined,
      giftId: valid(e.giftId) ? e.giftId : undefined,
    }
  }
}
