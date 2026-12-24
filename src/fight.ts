import { rig } from './rig.ts'
import { Application, Assets, Container, Graphics, Rectangle, Text, Texture } from 'pixi.js'
import type { Arena, Hit, Team } from './game.ts'
import { signatures, type Options } from './options.ts'

type Frame = ReturnType<Arena['snapshot']> & { options: Options }
const colors = [0x55caff, 0xff863b, 0xaffe35, 0xdb80ff, 0xff3434]
const teams = ['blue', 'orange'] as const
export function lineup(state: Frame) {
  return {
    blue: state.pair[0],
    orange: state.pair[1],
    stage: state.options.stage < 0 ? state.arenaIndex % 3 : state.options.stage,
  }
}

function fighter(textures: Texture[]) {
  const body = new Container()
  const armor = new Container()
  const parts = textures.map((texture, i) => rig(texture, i, colors[i]))
  armor.addChild(...parts.map((p) => p.root))
  const glow = new Graphics()
  const guard = new Graphics()
  const damage = new Graphics()
  body.addChild(glow, armor, damage, guard)
  return { body, armor, glow, guard, damage, parts }
}

export async function fight(host: HTMLElement, read: () => Frame) {
  const app = new Application()
  await app.init({ width: 960, height: 680, backgroundAlpha: 0, antialias: true, preference: 'canvas' })
  const atlas = await Assets.load<Texture>('/fighters.webp')
  const textures = colors.slice(0, 4).map(
    (_, i) =>
      new Texture({
        source: atlas.source,
        frame: new Rectangle((i % 2) * 627, Math.floor(i / 2) * 627, 627, 627),
      }),
  )
  textures.push(await Assets.load<Texture>('/omega.webp'))
  host.append(app.canvas)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const stage = app.stage
  const weather = new Graphics()
  const shadow = new Graphics()
  const robots = { blue: fighter(textures), orange: fighter(textures) }
  const sparks = new Graphics()
  const label = new Text({
    text: '',
    style: {
      fontFamily: 'Arial',
      fontWeight: '900',
      fontSize: 47,
      fill: 0xffffff,
      stroke: { color: 0x070b15, width: 8 },
    },
  })
  label.anchor.set(0.5)
  stage.addChild(weather, shadow, robots.blue.body, robots.orange.body, sparks, label)
  const pending: Hit[] = []
  let current: Hit | undefined
  let last = 0
  let age = 0
  let clock = 0
  let ending = 0
  let previous: Frame | undefined
  let firstFrame = true
  let frameCount = 0
  let sampled = performance.now()
  let low = false
  let slowIntervals = 0
  app.ticker.add((ticker) => {
    const state = read()
    const still = reduced.matches
    const lineupNow = lineup(state)
    frameCount++
    const now = performance.now()
    if (now - sampled >= 3000) {
      const rate = (frameCount * 1000) / (now - sampled)
      slowIntervals = rate < 39 && !document.hidden ? slowIntervals + 1 : 0
      if (slowIntervals >= 2 && state.options.adaptive) low = true
      host.dataset.fps = String(Math.round(rate))
      sampled = now
      frameCount = 0
    }
    if (state !== previous) {
      app.ticker.maxFPS = low && state.options.adaptive ? 30 : state.options.fps
      host.dataset.stage = String(lineupNow.stage)
      if (!state.hits.length || state.arenaIndex !== previous?.arenaIndex || (state.hit?.id ?? 0) < last) {
        pending.length = 0
        current = undefined
        last = 0
      }
      if (firstFrame || (last === 0 && (previous?.hit?.id ?? 0) >= 1000000000)) {
        last = state.hit?.id ?? 0
        firstFrame = false
      }
      for (const hit of state.hits)
        if (hit.id > last) {
          pending.push(hit)
          last = hit.id
        }
      if (pending.length > 32) pending.splice(0, pending.length - 32)
      previous = state
    }
    const dt = state.phase === 'paused' ? 0 : ticker.deltaMS
    clock += dt
    age += dt * (state.winner && !still && ending < 0.7 && !pending.length ? 0.48 : 1)
    ending = state.winner ? Math.min(1, ending + dt / 1050) : 0
    const duration = state.winner && !pending.length ? 850 : Math.max(100, 560 / (1 + pending.length))
    if (!current || age >= duration) {
      current = pending.shift()
      age = 0
    }
    const hit = current
    const progress = age / duration
    const impact = hit && !still ? Math.sin(Math.PI * progress) ** 3 : 0
    const offensive = hit && ['attack', 'ultimate', 'special'].includes(hit.move)
    const ultimate = hit?.move === 'ultimate'
    const zoom = still
      ? 1
      : 1 + (ultimate ? impact * 0.095 : state.winner ? 0.065 * Math.sin(ending * Math.PI) : 0)
    stage.scale.set(zoom)
    stage.position.set(480 * (1 - zoom) + (ultimate ? impact * Math.sin(age / 9) * 10 : 0), 340 * (1 - zoom))
    weather.clear()
    shadow.clear()
    for (let i = 0; i < (low ? 16 : 42); i++) {
      const t = still ? 0 : clock
      const x = (i * 251 + t * 0.018) % 960
      const y = (i * 67 + t * 0.55) % 680
      if (lineupNow.stage === 0)
        weather
          .moveTo(x, y)
          .lineTo(x - 7, y + 28)
          .stroke({ color: 0x9beaff, width: 2, alpha: 0.38 })
      else
        weather
          .circle(x, lineupNow.stage === 1 ? 680 - y / 1.3 : (i * 37) % 680, 1 + (i % 4))
          .fill({ color: lineupNow.stage === 1 ? 0xffb345 : 0xc3e6ff, alpha: 0.65 })
    }
    if (!still && !low) {
      const light = [0x59bbff, 0xff722b, 0x966dff][lineupNow.stage]
      weather
        .ellipse(480, 545, 465, 65)
        .fill({ color: light, alpha: 0.09 + 0.04 * Math.sin(clock / 600) + impact * 0.12 })
      if (state.champion)
        for (let i = 0; i < 36; i++)
          weather
            .rect((i * 79) % 960, (i * 101 + clock * 0.18) % 680, 7, 13)
            .fill(i % 2 ? 0xffdc75 : 0xffffff)
    }
    for (const team of teams) {
      const { body, armor, glow, guard, damage, parts } = robots[team]
      const sign = team === 'blue' ? 1 : -1
      const index = lineupNow[team]
      const color = colors[index]
      const acting = hit?.team === team
      const windup = !still && progress < 0.3 ? Math.sin((progress / 0.3) * Math.PI) : 0
      const lunge = offensive && acting ? impact - windup * 0.23 : 0
      const recoil =
        offensive && !acting && hit.amount && !still && progress > 0.38
          ? Math.sin((Math.PI * (progress - 0.38)) / 0.62) ** 2
          : 0
      const dodge = hit?.move === 'dodge' && !acting ? impact : 0
      const dance = hit?.move === 'dance' && acting ? impact : 0
      const idle = still ? 0 : Math.sin(clock / 280 + sign)
      const victory = state.winner === team
      const fall = !state.hp[team] ? (still ? 1 : ending ** 2) : 0
      for (let i = 0; i < parts.length; i++) parts[i].root.visible = i === index
      parts[index].pose(lunge, idle, state.shield[team], lunge + dodge + dance, recoil)
      armor.scale.set(index === 4 ? 1.13 : 1)
      armor.tint = state.hp[team] <= state.maxHP[team] * 0.25 ? 0xffbbaa : 0xffffff
      const x = 480 - sign * 219 + sign * (lunge * 46 - recoil * (ultimate ? 67 : 42) - dodge * 54)
      shadow.ellipse(x, 556, 196, 26).fill({ color: 0x020513, alpha: 0.65 })
      body.scale.x = sign
      body.position.set(x, 554 + idle * 5 - 80 * dance - (victory ? Math.abs(idle) * 42 : 0))
      body.rotation = sign * (lunge * 0.09 - recoil * 0.15 - fall * 1.12 + dance * 0.2 - dodge * 0.18)
      glow.clear()
      guard.clear()
      damage.clear()
      if (acting && (hit?.move === 'transform' || hit?.move === 'legendary')) {
        armor.tint = 0xffe270
        for (let i = 0; i < 5; i++) {
          const y = still ? i * 78 : (i * 78 + age * 0.8) % 390
          const paint = i % 2 ? color : 0xffe270
          if (index === 0)
            glow
              .moveTo(-170, -y)
              .lineTo(20, -y - 46)
              .lineTo(-18, -y + 18)
              .lineTo(176, -y)
              .stroke({ color: paint, width: 7 })
          else if (index === 1) glow.poly([-150, -y, 0, -y - 92, 150, -y]).stroke({ color: paint, width: 9 })
          else if (index === 2) glow.circle(Math.sin(i * 25) * 145, -y, 36).stroke({ color: paint, width: 6 })
          else glow.ellipse(0, -y, 198, 28).stroke({ color: paint, width: 8 })
        }
      }
      if (victory || (acting && (hit?.move === 'transform' || hit?.move === 'legendary') && !low)) {
        for (let r = 1; r <= (low ? 3 : 8); r++)
          glow.circle(0, -195, 130 + r * 10).fill({ color, alpha: 0.052 })
      }
      if (state.shield[team])
        guard.ellipse(86, -220, 137, 227).fill({ color, alpha: 0.18 }).stroke({ width: 8, color })
      const health = state.hp[team] / state.maxHP[team]
      if (health <= 0.75)
        damage.moveTo(40, -178).lineTo(17, -142).lineTo(31, -129).stroke({ width: 6, color: 0x160f22 })
      if (health <= 0.25 && !still) {
        for (let i = 0; i < 6; i++) {
          const phase = (clock / 900 + i / 6) % 1
          damage
            .circle(38 + Math.sin(phase * 6) * 18, -140 - phase * 195, 6 + phase * 20)
            .fill({ color: 0x553f38, alpha: (1 - phase) * 0.65 })
        }
      }
      if (!health && !still && ending < 1) {
        for (let i = 0; i < 14; i++)
          damage
            .rect(
              Math.cos(i * 13) * ending * 240,
              -210 - Math.sin(i) * ending * 245 + ending ** 2 * 280,
              14,
              9,
            )
            .fill({ color: i % 2 ? 0xffbc47 : color, alpha: 1 - ending })
      }
      if (health <= 0.5) {
        damage
          .moveTo(-98, -266)
          .lineTo(-44, -233)
          .lineTo(-70, -216)
          .lineTo(-31, -191)
          .stroke({ width: 7, color: 0x150d23 })
        damage.circle(-45, -231, 6).fill(0xff7624)
      }
    }
    sparks.clear()
    label.visible = !!hit
    if (!hit) return
    const sign = hit.team === 'blue' ? 1 : -1
    const x = 480 + sign * (offensive ? 122 : -220)
    const color = colors[lineupNow[hit.team]]
    const amount = hit.amount ? '−' + hit.amount : 'BLOCK'
    label.text = ultimate
      ? signatures[lineupNow[hit.team]]
      : offensive
        ? (hit.critical ? 'CRIT ' : '') + amount
        : hit.move === 'heal'
          ? '+' + hit.amount
          : hit.move.toUpperCase()
    label.position.set(ultimate ? 480 : x, 116 - (still ? 0 : progress * 52))
    if (still) return
    if (offensive) {
      if (ultimate || hit.move === 'special') {
        sparks.moveTo(480 - sign * 195, 310)
        for (let i = 1; i <= 16; i++)
          sparks.lineTo(480 + sign * (i * 24 - 195), 310 + Math.sin(i * 3 + age / 30) * 25)
        sparks.stroke({ color, width: ultimate ? 18 : 8, alpha: 0.85 })
      }
      const reach = 190 * impact
      sparks
        .moveTo(480 - sign * 95, 307)
        .lineTo(480 + sign * (reach - 95), 290)
        .stroke({ color, width: hit.move === 'attack' ? 26 : 57, alpha: 0.75 })
      sparks.circle(480 + sign * (reach - 95), 290, impact * 46).fill({ color: 0xffffff, alpha: 0.82 })
    }
    if (hit.move === 'legendary') {
      for (let i = 0; i < 7; i++)
        sparks
          .circle(480, 340, progress * 820 + i * 40)
          .stroke({ width: 14, color: 0xffd371, alpha: 1 - progress })
    }
    if (ultimate) {
      const style = lineupNow[hit.team]
      if (style === 0)
        for (let i = -1; i <= 1; i++)
          sparks
            .moveTo(x + i * 72, 0)
            .lineTo(x + i * 72 - 58, 180)
            .lineTo(x + i * 72 + 12, 168)
            .lineTo(x, 340)
            .stroke({ width: 9, color: 0x94f8ff, alpha: impact })
      if (style === 1) sparks.circle(x, progress * 320, 92 * impact).fill(0xff4711)
      if (style === 2)
        for (let j = 0; j < 14; j++)
          sparks.circle(x + 180 * Math.sin(j), progress * 420 + j * 8, 9).fill(color)
      if (style === 3) sparks.ellipse(x, 540, progress * 470, 70).stroke({ width: 18, color })
    }
    if (!offensive && hit.move !== 'celebrate' && hit.move !== 'legendary') return
    for (let i = 0; i < 26; i++) {
      const angle = (i * Math.PI) / 13
      const radius = progress * (hit.move === 'celebrate' ? 580 : ultimate ? 330 : 152) * (1 + (i % 3) / 5)
      sparks
        .circle(x + Math.cos(angle) * radius, 290 + Math.sin(angle) * radius, 7 * (1 - progress))
        .fill(i % 2 ? color : 0xffffff)
    }
  })
}
