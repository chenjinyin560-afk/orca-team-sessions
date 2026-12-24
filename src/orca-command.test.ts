/** Orca's command, started for real; only the program is a stand-in. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { orcaIn } from '../test/stand-ins.mjs'
import { askOrca, type OrcaCommandError } from './orca-command'

let root: string
const before = process.env.ORCA_APP_RESOURCES_PATH
beforeEach(() => {
  root = process.env.ORCA_APP_RESOURCES_PATH = mkdtempSync(path.join(tmpdir(), 'team sessions command '))
})
afterEach(() => {
  if (before === undefined) delete process.env.ORCA_APP_RESOURCES_PATH
  else process.env.ORCA_APP_RESOURCES_PATH = before
  rmSync(root, { recursive: true, force: true })
})

const refusal = () => askOrca('agent', 'show', 'x').then(() => null, ({ code, message }: OrcaCommandError) => [code, message])

test('runs the command of the Orca that started the plugin; every word gets there as it is', async () => {
  const orca = await orcaIn(root, { id: 'r1', ok: true, result: { terminal: { handle: 'term_1' } } })
  const words = ['terminal', 'create', '--command', 'Set-Location -LiteralPath \'D:\\我的 项目\'; codex "$HOME" `x`']
  assert.deepEqual(await askOrca(...words), { terminal: { handle: 'term_1' } })
  assert.deepEqual(await orca.heard(), [[...words, '--json']])
})

test('what Orca refuses has its code and its words; something that is no answer is an error, too', async () => {
  await orcaIn(root, { id: 'r1', ok: false, error: { code: 'agent_unknown', message: 'No agent x on this Orca.' } })
  assert.deepEqual(await refusal(), ['agent_unknown', 'No agent x on this Orca.'])
  await orcaIn(root, '')
  await assert.rejects(askOrca('agent', 'show', 'x'))
  rmSync(path.join(root, 'bin', 'orca-ide'))
  assert.equal((await refusal())?.[0], 'no_command', 'there is no such command')
})
