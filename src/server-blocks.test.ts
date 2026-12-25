/**
 * What this plugin knows of what its team server can do: of the released ones, which are run here from the code in Git, that
 * they have none of the newer pages, and of the one of now, what is turned off there. The panel says why pages are missing by
 * this (src/view/test/missing-pages.test.ts).
 */
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterEach, assert, mockHost } from 'orca/testing'
import { startProgram } from '../server/test/team-server.mjs'
import { needsOlder, needsReleased, OLDER, RELEASED, releasedInto } from '../test/released.mjs'
import type { Status } from './protocol'
import * as main from './worker'
import { mountPlain, type PlainWorker } from './worker/testing'

const run = promisify(execFile)
const PAGES = ['feishu', 'knowledge', 'skills']
const HERE = fileURLToPath(new URL('..', import.meta.url))
let root = ''
let server: Awaited<ReturnType<typeof startProgram>> | null = null
let worker: PlainWorker | null = null

afterEach(async () => {
  await worker?.deactivate()
  await server?.end()
  ;[worker, server] = [null, null]
  if (root) rmSync(root, { recursive: true, force: true })
  root = ''
})

/** 安 joins a team whose server is the code in the folder `code`, without connecting her computer. */
async function joins(code: string): Promise<void> {
  server = await startProgram(code, path.join(root, 'data'))
  process.env.HOME = process.env.USERPROFILE = root
  delete process.env.CLAUDE_CONFIG_DIR
  worker = await mountPlain(main, { host: mockHost({ results: { 'secrets.protection': { status: 'unavailable' }, 'workspace.list': { truncated: false, workspaces: [] } } }) })
  await worker.request('team.join', { server: server.address, name: '安', code: 'setup', connect: false })
}
/** Which of the pages there are, and which are turned off, once the server has said it. */
async function told(check: (status: Status) => boolean = () => true): Promise<[string[], string[]]> {
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 50))) {
    const status = await worker!.request('team.status')
    if (status.blocks && check(status)) return [PAGES.filter((name) => status.blocks!.includes(name)), PAGES.filter((name) => status.off?.includes(name))]
  }
  throw new Error('The server has not said what it can do')
}

for (const [release, needed] of [[OLDER, needsOlder], [RELEASED, needsReleased]] as const) {
  test(`the released server (${release}) has none of the newer pages, which is known, and is not taken for turned off`, needed, async () => {
    root = mkdtempSync(path.join(tmpdir(), 'team-sessions-blocks-'))
    await releasedInto(path.join(root, 'released'), release)
    await joins(path.join(root, 'released'))
    assert.deepEqual(await told(), [[], []])
  })
}

test('of the server of now all of them are known, and which of them is turned off when it is asked the next time', async () => {
  root = mkdtempSync(path.join(tmpdir(), 'team-sessions-blocks-'))
  await joins(HERE)
  assert.deepEqual(await told(), [PAGES, []])
  await run(process.execPath, [path.join(HERE, 'server', 'switch.mjs'), 'off', 'knowledge'], { env: { DATA: path.join(root, 'data') } })
  const { address } = server!
  await server!.end()
  // The same address again: whoever is there meets a server that was started anew.
  server = await startProgram(HERE, path.join(root, 'data'), { PORT: new URL(address).port })
  assert.deepEqual(await told((status) => Boolean(status.off?.length)), [['feishu', 'skills'], ['knowledge']])

  // Guards: function review of 12-24, 待办和加入 14. Turned on while the server runs: it goes on, and so does the connection.
  await run(process.execPath, [path.join(HERE, 'server', 'switch.mjs'), 'on', 'knowledge'], { env: { DATA: path.join(root, 'data') } })
  await worker!.request('panel.open', { filter: {} })
  assert.deepEqual(await told((status) => !status.off?.length), [PAGES, []], 'whoever opens the panel or presses 刷新 has it')
})
