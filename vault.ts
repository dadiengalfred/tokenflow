import {keyPath,seal,unlock} from './keys.ts'
import { Keypair } from '@stellar/stellar-sdk'
import {
  existsSync,
  renameSync,
  mkdirSync,
  lstatSync,
  readFileSync,
  openSync,
  closeSync,
  fsyncSync,
  writeFileSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
process.umask(0o077)
export function vault(id: string = randomUUID()) {
  assert(/^[0-9a-f-]{36}$/.test(id))
  const dir = '.private/' + id
  mkdirSync('.private', { recursive: true, mode: 0o700 })
  function secure(path: string) {
    const st = lstatSync(path)
    assert(
      st.isDirectory() &&
        st.uid === process.getuid!() &&
        (st.mode & 0o077) === 0,
    )
  }
  secure('.private')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  secure(dir)
  const owner = new DatabaseSync(dir + '/owner.sqlite')
  owner.exec('BEGIN EXCLUSIVE')
  process.once('exit', () => owner.close())
  const db = new DatabaseSync(dir + '/run.sqlite')
  db.exec(
    'PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA fullfsync=ON;CREATE TABLE IF NOT EXISTS journal(k TEXT PRIMARY KEY,v TEXT NOT NULL)',
  )
  const get = (k: string) =>
    db.prepare('SELECT v FROM journal WHERE k=?').get(k)?.v as
      string | undefined
  const put = (k: string, v: string) =>
    db.prepare('INSERT INTO journal VALUES(?,?)').run(k, v)
  function load(role: string) {
    const path = keyPath(dir,role)
    if (!get(role) && !existsSync(path)) {
      const tmp = path + '.' + randomUUID()
      const f = openSync(tmp, 'wx', 0o600)
      const pair = Keypair.random()
      writeFileSync(f, seal(role,pair))
      fsyncSync(f)
      closeSync(f)
      renameSync(tmp, path)
    }
    const st = lstatSync(path)
    assert(
      st.isFile() && st.uid === process.getuid!() && (st.mode & 0o077) === 0,
    )
    const pair = unlock(role,path)
    if (!get(role)) {
      assert(!get('mode') && !get('upload'))
      put(role, pair.publicKey())
    }
    assert(pair.publicKey() === get(role))
    return pair
  }
  const buyer = load('buyer'),
    merchant = load('merchant'),
    key = load('commitment')
  const fd = openSync(dir, 'r')
  fsyncSync(fd)
  closeSync(fd)
  console.log('run', id)
  return { buyer, merchant, key, dir, get, put, id }
}
