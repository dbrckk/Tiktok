import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { defaultGifts, giftMoves, type Arena, type GiftMap } from './game.ts'
import { defaults, validate } from './options.ts'

export function history(arena: Arena, mode: string, file = process.env.ARENA_DB || 'arena.sqlite') {
  const db = new DatabaseSync(file)
  if (Number(db.prepare('PRAGMA user_version').get()?.user_version) > 6)
    throw Error('Unsupported database version')
  db.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS battles(session TEXT, mode TEXT, time INTEGER, round INTEGER, winner TEXT, blue INTEGER, orange INTEGER, champion TEXT);
    CREATE TABLE IF NOT EXISTS gifts(id TEXT PRIMARY KEY, time INTEGER);
    CREATE TABLE IF NOT EXISTS settings(mode TEXT PRIMARY KEY, mapping TEXT);
    CREATE TABLE IF NOT EXISTS preferences(mode TEXT PRIMARY KEY, data TEXT);
    CREATE TABLE IF NOT EXISTS recovery(mode TEXT PRIMARY KEY, data TEXT);
    CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, mode TEXT, started INTEGER, updated INTEGER, payout INTEGER, seconds REAL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS people(session TEXT, player TEXT, comments INTEGER DEFAULT 0, likes INTEGER DEFAULT 0, gifts INTEGER DEFAULT 0, PRIMARY KEY(session,player));
    CREATE TABLE IF NOT EXISTS rewards(session TEXT, gift TEXT, move TEXT, quantity INTEGER, value REAL);
    CREATE TABLE IF NOT EXISTS activations(session TEXT, move TEXT, count INTEGER, PRIMARY KEY(session,move));
    CREATE INDEX IF NOT EXISTS reward_session ON rewards(session);
    CREATE INDEX IF NOT EXISTS battle_session ON battles(session);
    CREATE INDEX IF NOT EXISTS player_history ON people(player);
    CREATE TABLE IF NOT EXISTS broadcast(mode TEXT PRIMARY KEY, session TEXT, active INTEGER);
    CREATE TABLE IF NOT EXISTS rounds(session TEXT, format INTEGER, fighterA INTEGER, fighterB INTEGER, stage INTEGER, duration REAL, players INTEGER);
    CREATE TABLE IF NOT EXISTS xp(session TEXT, day TEXT, player TEXT, points INTEGER, wins INTEGER DEFAULT 0, PRIMARY KEY(session,day,player));
    CREATE INDEX IF NOT EXISTS xp_player ON xp(player);
    CREATE TABLE IF NOT EXISTS delivery(session TEXT PRIMARY KEY, received INTEGER DEFAULT 0, shown INTEGER DEFAULT 0, combat INTEGER DEFAULT 0);
    PRAGMA user_version=6;
    COMMIT;
  `)
  // Older releases stored every environment in one database. Copy each
  // rehearsal mode once, leaving the original and LIVE gift IDs untouched.
  if (
    !process.env.ARENA_DB &&
    mode !== 'live' &&
    file === 'arena-' + mode + '.sqlite' &&
    existsSync('arena.sqlite')
  ) {
    db.exec('CREATE TABLE IF NOT EXISTS migrated(mode TEXT PRIMARY KEY)')
    if (!db.prepare('SELECT mode FROM migrated WHERE mode=?').get(mode)) {
      db.exec("ATTACH DATABASE 'arena.sqlite' AS legacy")
      const tables = new Set(
        db
          .prepare("SELECT name FROM legacy.sqlite_master WHERE type='table'")
          .all()
          .map((row) => row.name),
      )
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const table of ['settings', 'preferences', 'recovery', 'sessions', 'broadcast', 'battles']) {
          if (tables.has(table))
            db.prepare(
              'INSERT OR IGNORE INTO main.' + table + ' SELECT * FROM legacy.' + table + ' WHERE mode=?',
            ).run(mode)
        }
        for (const table of ['people', 'rewards', 'activations', 'xp', 'rounds']) {
          if (tables.has(table) && tables.has('sessions'))
            db.prepare(
              'INSERT OR IGNORE INTO main.' +
                table +
                ' SELECT * FROM legacy.' +
                table +
                ' WHERE session IN (SELECT id FROM legacy.sessions WHERE mode=?)',
            ).run(mode)
        }
        db.prepare('INSERT INTO migrated VALUES(?)').run(mode)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      } finally {
        db.exec('DETACH DATABASE legacy')
      }
    }
  }
  const previous = db.prepare('SELECT * FROM broadcast WHERE mode=?').get(mode)
  let session = String(previous?.session ?? '')
  let active = Boolean(previous?.active)
  function start() {
    if (active) return
    const id = randomUUID()
    const now = Date.now()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT INTO sessions(id,mode,started,updated) VALUES(?,?,?,?)').run(id, mode, now, now)
      db.prepare('INSERT OR REPLACE INTO broadcast VALUES(?,?,1)').run(mode, id)
      db.exec('COMMIT')
      session = id
      active = true
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const saved = db.prepare('SELECT mapping FROM settings WHERE mode=?').get(mode)
  arena.gifts = saved ? JSON.parse(String(saved.mapping)) : { ...defaultGifts }
  const prefs = db.prepare('SELECT data FROM preferences WHERE mode=?').get(mode)
  if (prefs) arena.configure({ ...defaults, ...JSON.parse(String(prefs.data)) })
  const checkpoint = db.prepare('SELECT data FROM recovery WHERE mode=?').get(mode)
  if (checkpoint && (active || !previous)) {
    const data = JSON.parse(String(checkpoint.data))
    arena.restore(data)
    if (!previous && data.stage !== 'idle') start()
  }
  const insert = db.prepare('INSERT INTO battles VALUES(?,?,?,?,?,?,?,?)')
  const gift = db.prepare('INSERT OR IGNORE INTO gifts VALUES(?,?)')
  const read = db.prepare('SELECT * FROM battles WHERE mode=? ORDER BY rowid DESC LIMIT 20')
  let rows = read.all(mode)
  const write = db.prepare('INSERT OR REPLACE INTO recovery VALUES(?,?)')
  const touch = db.prepare('UPDATE sessions SET updated=? WHERE id=?')
  let lastSave = 0
  let phase = ''
  function save(force = false) {
    const now = Date.now()
    if (!force && phase === arena.phase && now - lastSave < 5000) return
    write.run(mode, JSON.stringify(arena.checkpoint()))
    if (active) touch.run(now, session)
    lastSave = now
    phase = arena.phase
  }
  arena.onBattle = (battle) => {
    db.exec('BEGIN')
    try {
      const match = arena.matchInfo()
      db.prepare('INSERT INTO rounds VALUES(?,?,?,?,?,?,?)').run(
        session,
        match.format,
        match.pair[0],
        match.pair[1],
        match.stage,
        arena.elapsed / 1000,
        match.players,
      )
      const won = db.prepare('UPDATE xp SET wins=wins+1 WHERE session=? AND player=? AND day=?')
      for (const user of arena.winningPlayers()) won.run(session, identity(user), day())
      insert.run(
        session,
        mode,
        Date.now(),
        battle.round,
        battle.winner,
        battle.blue,
        battle.orange,
        battle.champion,
      )
      db.prepare('UPDATE sessions SET seconds=seconds+? WHERE id=?').run(arena.elapsed / 1000, session)
      save(true)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    rows = read.all(mode)
  }
  const player = db.prepare(`INSERT INTO people VALUES(?,?,?,?,?)
    ON CONFLICT(session,player) DO UPDATE SET comments=comments+excluded.comments,
    likes=likes+excluded.likes, gifts=gifts+excluded.gifts`)
  const reward = db.prepare('INSERT INTO rewards VALUES(?,?,?,?,?)')
  const activation = db.prepare(
    'INSERT INTO activations VALUES(?,?,1) ON CONFLICT(session,move) DO UPDATE SET count=count+1',
  )
  const day = () => new Date().toISOString().slice(0, 10)
  const identity = (user: string) =>
    createHash('sha256')
      .update(mode + '|' + user)
      .digest('hex')
  const points = db.prepare(
    'INSERT INTO xp(session,day,player,points) VALUES(?,?,?,1) ON CONFLICT(session,day,player) DO UPDATE SET points=points+1',
  )
  const profile = db.prepare(
    'SELECT total(points) points, count(DISTINCT session) visits FROM xp WHERE player=?',
  )
  arena.reward = (user) => {
    if (!active) return
    const hash = identity(user)
    points.run(session, day(), hash)
    const result = profile.get(hash)!
    return { points: Number(result.points), returning: Number(result.visits) > 1 }
  }
  arena.recordEvent = (event, move) => {
    const quantity = event.type === 'gift' ? (event.quantity ?? 1) : 0
    const hash = event.user ? identity(event.user) : undefined
    if (!active)
      return event.type !== 'gift' || mode !== 'live' || gift.run(event.id, Date.now()).changes === 1
    if (event.type !== 'gift') {
      if (hash) player.run(session, hash, Number(event.type === 'comment'), Number(event.type === 'like'), 0)
      return true
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      if (mode === 'live' && !gift.run(event.id, Date.now()).changes) {
        db.exec('ROLLBACK')
        return false
      }
      if (hash) player.run(session, hash, 0, 0, quantity)
      reward.run(session, event.giftId ?? 'small', move ?? 'visual', quantity, event.value ?? null)
      db.prepare(
        'INSERT INTO delivery(session,received,combat) VALUES(?,1,?) ON CONFLICT(session) DO UPDATE SET received=received+1,combat=combat+excluded.combat',
      ).run(session, Number(['shield', 'ultimate', 'special'].includes(move ?? '')))
      activation.run(session, move ?? 'visual')
      db.exec('COMMIT')
      return true
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const effects = db.prepare('SELECT move,count FROM activations WHERE session=? ORDER BY count DESC')
  const summary = db.prepare(`
    SELECT id,mode,started,updated,payout,
      (SELECT count(*) FROM people WHERE session=s.id) participants,
      (SELECT count(*) FROM people p WHERE p.session=s.id AND EXISTS
        (SELECT 1 FROM people q JOIN sessions old ON q.session=old.id WHERE q.player=p.player AND old.mode=s.mode AND old.started<s.started)) returningPlayers,
      (SELECT count(*) FROM people WHERE session=s.id AND gifts>0) supporters,
      (SELECT total(comments) FROM people WHERE session=s.id) comments,
      (SELECT total(likes) FROM people WHERE session=s.id) likes,
      (SELECT total(quantity) FROM rewards WHERE session=s.id) gifts,
      (SELECT sum(value) FROM rewards WHERE session=s.id) providerValue,
      (SELECT received FROM delivery WHERE session=s.id) giftEvents,
      (SELECT shown FROM delivery WHERE session=s.id) presented,
      (SELECT combat FROM delivery WHERE session=s.id) combatActivations,
      (SELECT group_concat('id:' || gift || '=' || qty,'|') FROM (SELECT gift,sum(quantity) qty FROM rewards WHERE session=s.id GROUP BY gift)) giftMix,
      (SELECT count(*) FROM battles WHERE session=s.id) battles,seconds
    FROM sessions s WHERE s.mode=? ORDER BY started DESC LIMIT 50`)
  const breakdown = db.prepare(
    'SELECT gift,move,total(quantity) quantity FROM rewards WHERE session=? GROUP BY gift,move ORDER BY quantity DESC LIMIT 20',
  )
  function prune() {
    const cutoff = Date.now() - arena.options.retention * 86400000
    for (const table of ['people', 'rewards', 'battles', 'activations', 'rounds', 'xp', 'delivery']) {
      db.prepare(
        'DELETE FROM ' + table + ' WHERE session IN (SELECT id FROM sessions WHERE updated<? AND mode=?)',
      ).run(cutoff, mode)
    }
    db.prepare('DELETE FROM sessions WHERE updated<? AND mode=?').run(cutoff, mode)
    db.exec('PRAGMA optimize')
    rows = read.all(mode)
  }
  prune()
  const leaders = db.prepare(`SELECT substr(player,1,7) tag,sum(points) score,sum(wins) wins,
    (SELECT total(points) FROM xp old WHERE old.player=x.player) lifetime
    FROM xp x JOIN sessions s ON s.id=x.session WHERE x.day=? AND s.mode=?
    GROUP BY player ORDER BY score DESC LIMIT 10`)
  const formats = db.prepare(`SELECT format,stage,fighterA,fighterB,count(*) matches,sum(players) players
    FROM rounds WHERE session=? GROUP BY format,stage,fighterA,fighterB ORDER BY matches DESC`)
  const periods = db.prepare(`SELECT strftime(?,started/1000,'unixepoch') period, count(*) broadcasts,
    total(updated-started)/3600000 hours, sum(payout) payout FROM sessions WHERE mode=?
    GROUP BY period ORDER BY period DESC LIMIT 12`)
  const shown = db.prepare('UPDATE delivery SET shown=shown+1 WHERE session=? AND shown<received')
  const started = () =>
    Number(db.prepare('SELECT started FROM sessions WHERE id=?').get(session)?.started ?? 0)
  let origin = active ? started() : 0
  arena.onStart = () => {
    if (!active) {
      start()
      origin = started()
    }
  }
  const maintenance = setInterval(prune, 86400000).unref()
  return {
    save,
    get id() {
      return active ? session : ''
    },
    acknowledge(id: string) {
      if (id) shown.run(id)
    },
    expired(now: number) {
      return (
        active && arena.options.sessionMinutes > 0 && now - origin >= arena.options.sessionMinutes * 60000
      )
    },
    get active() {
      return active
    },
    get ended() {
      return !!session && !active
    },
    start() {
      if (!active) {
        arena.beginSession()
        start()
        origin = started()
        save(true)
      }
    },
    end() {
      if (!active) return
      arena.action('stop')
      save(true)
      db.prepare('UPDATE broadcast SET active=0 WHERE mode=?').run(mode)
      active = false
    },
    close() {
      clearInterval(maintenance)
      save(true)
      db.close()
    },
    report: () => ({
      session,
      active,
      community: leaders.all(day(), mode),
      modes: formats.all(session),
      periods: ['%Y-%m-%d', '%Y-W%W', '%Y-%m'].map((pattern) => periods.all(pattern, mode)),
      effects: effects.all(session),
      sessions: summary.all(mode),
      breakdown: breakdown.all(session),
      history: rows,
    }),
    importPayouts(rows: unknown) {
      if (mode !== 'live' || !Array.isArray(rows) || !rows.length || rows.length > 100) return false
      const update = db.prepare("UPDATE sessions SET payout=? WHERE id=? AND mode='live'")
      db.exec('BEGIN')
      try {
        for (const row of rows) {
          if (
            !row ||
            typeof row.id !== 'string' ||
            !Number.isSafeInteger(row.cents) ||
            row.cents < 0 ||
            !update.run(row.cents, row.id).changes
          ) {
            db.exec('ROLLBACK')
            return false
          }
        }
        db.exec('COMMIT')
        return true
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    payout(id: unknown, cents: unknown) {
      if (
        mode !== 'live' ||
        typeof id !== 'string' ||
        typeof cents !== 'number' ||
        !Number.isSafeInteger(cents) ||
        cents < 0
      )
        return false
      return (
        db.prepare("UPDATE sessions SET payout=? WHERE id=? AND mode='live'").run(cents, id).changes === 1
      )
    },
    settings(value: unknown) {
      const options = validate(value)
      if (!options) return false
      db.prepare('INSERT OR REPLACE INTO preferences VALUES(?,?)').run(mode, JSON.stringify(options))
      arena.configure(options)
      return true
    },
    configure(value: unknown) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false
      const entries = Object.entries(value)
      if (
        !entries.length ||
        entries.length > 50 ||
        entries.some(([id, move]) => !/^[\w-]{1,64}$/.test(id) || !giftMoves.includes(move))
      )
        return false
      db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(mode, JSON.stringify(value))
      arena.gifts = value as GiftMap
      return true
    },
  }
}
