import { DatabaseSync, backup } from 'node:sqlite'
import { existsSync, renameSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const [operation, file] = process.argv.slice(2)
if (!file || !['backup', 'restore'].includes(operation)) {
  throw Error('Use npm run backup -- FILE or npm run restore -- FILE')
}
const live = process.env.LIVE_INGEST_TOKEN || process.env.LIVE_FEED_URL
const mode = process.env.ARENA_MODE === 'test' ? 'test' : 'demo'
const database = resolve(process.env.ARENA_DB || (live ? 'arena.sqlite' : 'arena-' + mode + '.sqlite'))
const source = operation === 'backup' ? database : resolve(file)
const target = operation === 'backup' ? resolve(file) : database
if (source === target || !existsSync(source))
  throw Error('Choose an existing source and a different destination.')
if (operation === 'backup' && existsSync(target)) throw Error('Choose an unused backup filename.')
if (['-wal', '-shm', '-journal'].some((suffix) => existsSync(target + suffix)))
  throw Error('Close the database before restoring.')
const input = new DatabaseSync(source, { readOnly: true })
const temp = target + '.' + randomUUID()
try {
  const version = Number(input.prepare('PRAGMA user_version').get()?.user_version)
  if (version > 6 || input.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok')
    throw Error('Unsupported or damaged database.')
  for (const table of ['gifts', 'battles', 'settings'])
    input.prepare('SELECT * FROM ' + table + ' LIMIT 0').all()
  await backup(input, temp)
  if (operation === 'restore' && existsSync(target)) {
    const current = new DatabaseSync(target, { readOnly: true })
    try {
      await backup(current, target + '.previous-' + Date.now())
    } finally {
      current.close()
    }
  }
  renameSync(temp, target)
  console.log('Database written to', target)
} finally {
  input.close()
  rmSync(temp, { force: true })
}
