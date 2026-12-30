/** Fifty computers report as much as they may at the same time, on a file that is full: whoever opens the panel meanwhile does not notice. */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ServerLink } from '../../host/link.mjs'
import { createKept, KEPT, REPORTS_FILE } from '../reports/kept.mjs'
import { Store } from '../store.mjs'
import { startProgram } from './team-server.mjs'

/** So many of these fill a request: 256 KB. */
const [COMPUTERS, ROUNDS, EACH] = [50, 4, 30]
const text = (at) => `第 ${at} 次没有做成：连不上 https://somewhere.example.com/a/b?c=d，再试「修登录」，${'关于退款任务为什么会重复执行。'.repeat(20)}`
const trail = Array.from({ length: 50 }, (_, at) => ({ at: at + 1, what: `GET /api/sessions/0d1f3c52-6f0e-4b7a-9c1d-${String(at).padStart(12, '0')}/items`, ms: at, ok: true }))
const stack = Array.from({ length: 20 }, (_, at) => `    at step${at} (/home/somebody/orca/plugins/team/src/view/page.ts:${at}:1)`).join('\n')
const entry = (id, at) => ({ id, at: Date.now(), where: 'panel', level: 'error', code: 'panel.draw', text: text(at), stack, times: 1, ms: null, trail })

test('what people do takes no longer while everybody reports', async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'reports-load-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const store = new Store(path.join(folder, 'team-sessions.db'))
  const people = Array.from({ length: COMPUTERS }, (_, at) => store.addUser(`同事 ${at}`, at === 0))
  const tokens = people.map((userId) => store.addToken(userId, 'app'))
  store.close()
  const kept = createKept({ file: path.join(folder, REPORTS_FILE), say: assert.fail, limits: { aDay: Infinity } })
  const large = { trail: Array.from({ length: 50 }, () => ({ at: 1, what: '长'.repeat(200) })), text: '长'.repeat(1_000), stack: 'x'.repeat(6_000) }
  let count = 0
  const isFull = () => {
    const found = kept.list({}, 1)[0]
    return found !== undefined && found.seq > 1 && kept.list({ before: 2 }, 1).length === 0
  }
  while (!isFull()) kept.add({ person: people[count % COMPUTERS], login: 'before', from: { plugin: '1' } }, Array.from({ length: 200 }, () => ({ ...entry(`before-${count++}`, 1), ...large })))
  kept.close()

  const program = await startProgram(fileURLToPath(new URL('../..', import.meta.url)), folder)
  t.after(() => program.end())
  const links = tokens.map((token) => new ServerLink({ server: program.address, token }))
  /** How long each of these takes, one after the other, until `isOver`. */
  const asking = async (isOver) => {
    const took = []
    do {
      for (const where of ['/api/sessions?limit=40', '/api/me', '/api/users']) {
        const begun = performance.now()
        await links[0].call('GET', where)
        took.push(performance.now() - begun)
      }
    } while (!isOver())
    return took.sort((one, other) => one - other)
  }
  const until = performance.now() + 1_000
  const alone = await asking(() => performance.now() > until)
  let isDone = false
  let taken = 0
  const begun = performance.now()
  const reporting = Promise.all(links.map(async (link, who) => {
    for (let round = 0; round < ROUNDS; round++) {
      const answer = await link.call('POST', '/api/reports', { from: { plugin: '1' }, entries: Array.from({ length: EACH }, (_, at) => entry(`${round}-${who}-${at}`, at)) })
      taken += answer.taken
    }
  })).finally(() => { isDone = true })
  const meanwhile = await asking(() => isDone)
  await reporting
  const seconds = (performance.now() - begun) / 1_000
  const of = (took) => ({ half: Math.round(took[took.length >> 1]), most: Math.round(took[Math.floor(took.length * 0.95)]), slowest: Math.round(took.at(-1)) })
  const data = new DatabaseSync(path.join(folder, REPORTS_FILE), { readOnly: true })
  const { bytes } = data.prepare('SELECT (page_count - freelist_count) * page_size AS bytes FROM pragma_page_count, pragma_freelist_count, pragma_page_size').get()
  data.close()
  t.diagnostic(`${count} reports filled the file; ${taken} more in ${seconds.toFixed(1)} s; ms alone ${JSON.stringify(of(alone))}, meanwhile ${JSON.stringify(of(meanwhile))}; ${bytes} bytes`)
  assert.equal(taken, COMPUTERS * ROUNDS * EACH)
  assert.ok(bytes <= KEPT.bytes)
  assert.ok(of(meanwhile).most < 150, `${JSON.stringify(of(meanwhile))} ms`)
})
