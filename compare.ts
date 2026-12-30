import { DatabaseSync } from 'node:sqlite'
import { Keypair, StrKey } from '@stellar/stellar-sdk'
import { commitment, deposit } from './rail.ts'
import { randomBytes } from 'node:crypto'
import { readFileSync, mkdtempSync } from 'node:fs'
import assert from 'node:assert/strict'
const manifest = JSON.parse(readFileSync('evidence/manifest.json', 'utf8'))
const file = manifest.runs.find((x: any) => x.mode === 'story' && x.accepted === 2).file
const rows = JSON.parse(
  readFileSync('evidence/' + file.replace('.json', '.proof.json'), 'utf8'),
)
for (const scenario of ['complete', 'interrupt', 'unpaid', 'restart'])
  for (let i = 0; i < 6; i++)
    for (const policy of i % 2 ? ['advance', 'batch'] : ['batch', 'advance']) {
      const path = mkdtempSync('.review/bench-') + '/db'
      function open() {
        const db = new DatabaseSync(path)
        db.exec(
          'PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS records(i INTEGER PRIMARY KEY,b TEXT,s TEXT)',
        )
        return db
      }
      let db = open()
      const k = Keypair.random(),
        ch = StrKey.encodeContract(randomBytes(32))
      let units = 0,
        delivered = 0,
        authorized = 0n
      const start = performance.now()
      function sign(n: bigint) {
        const b = commitment(ch, n),
          sig = k.sign(b)
        assert(k.verify(b, sig))
        authorized = n
        return Buffer.from(sig).toString('hex')
      }
      if (policy === 'advance')
        db.prepare("INSERT INTO records VALUES(0,'',?)").run(sign(deposit))
      for (const { batch: b } of rows) {
        if (b.index === 2 && scenario === 'interrupt') break
        delivered += b.units
        if (b.index === 2 && scenario === 'unpaid') break
        units += b.units
        const sig =
          policy === 'batch' || b.index === rows.length
            ? sign(BigInt(units) * 10000n)
            : ''
        const write = () =>
          db
            .prepare('INSERT OR IGNORE INTO records VALUES(?,?,?)')
            .run(b.index, JSON.stringify(b), sig)
        write()
        if (b.index === 1 && scenario === 'restart') {
          db.close()
          db = open()
          assert.equal(write().changes, 0)
        }
      }
      const ms = performance.now() - start
      db.close()
      console.log(
        JSON.stringify({
          scenario,
          i,
          policy,
          ms,
          units,
          delivered,
          authorized: String(authorized),
          excess: String(authorized - BigInt(units) * 10000n),
          unpaid: Math.max(0, delivered - Number(authorized / 10000n)),
          fees: null,
        }),
      )
    }
