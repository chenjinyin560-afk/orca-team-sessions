/** What a press on the plugin's name in the status bar asks of Orca. */
import { readFileSync } from 'node:fs'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { OrcaCommandError } from './orca-command'
import { PANEL, showsPanel, type Listed } from './show-panel'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')) as {
  contributes: { panels: { id: string }[]; commands: { id: string }[]; statusBarItems: { command?: string }[] }
}

/** A worker that has nothing but this, and an Orca whose command line answers `open`. */
async function mounted(open: () => unknown, there: { id: string; state: string }[] = []) {
  const workspaces = there.map(({ id, state }) => ({ id, kind: 'worktree', name: id, path: `/${id}`, branch: 'main', hostId: 'local', status: { state, unread: false, terminalCount: 1, lastActivityAt: null } }))
  const asked: string[][] = []
  const ask = (async (...words: string[]) => {
    asked.push(words)
    if (words[1] === 'open') return open()
    return { plugins: [{ pluginKey: 'other.notes', status: 'running' }, { pluginKey: 'acme.team-sessions', status: 'disabled' }, { pluginKey: 'dev.team-sessions', status: 'running' }] } satisfies Listed
  }) as Parameters<typeof showsPanel>[1]
  const host = mockHost({ results: { 'workspace.readContext': null, 'workspace.list': { truncated: false, workspaces } } })
  const went: string[] = []
  const window = { show: async (workspaceId: string, then: () => Promise<unknown> = async () => {}) => { went.push(workspaceId); await then(); return true } }
  const worker = await mountWorker({ default: (orca) => showsPanel(orca, ask, window) }, { host })
  return { worker, host, asked, went, shown: () => host.calls.filter(({ method }) => method === 'notifications.show').map(({ params }) => (params as { body: string }).body) }
}

test('the item in the status bar shows the panel of the plugin that runs; Orca is asked for its name once', async () => {
  const { worker, asked, shown } = await mounted(() => null)
  const { command } = manifest.contributes.statusBarItems[0]
  assert.deepEqual(manifest.contributes.commands.map(({ id }) => id), [command])
  await worker.command(command!)
  await worker.command(command!)
  const open = ['plugin', 'open', 'dev.team-sessions', '--panel', PANEL]
  assert.deepEqual([asked, shown()], [[['plugin', 'list'], open, open], []])
  assert.deepEqual(manifest.contributes.panels.map(({ id }) => id), [PANEL], 'the one panel that the manifest has')
})

const NONE = new OrcaCommandError('invalid_argument', 'Orca shows plugin panels beside an open workspace, and none is showing')

test('80 号：刚启用完，人还停在 Orca 的插件页，点底部的“团队会话”：先回到工作区，再打开面板，不弹“没能打开”', async () => {
  let isBeside = false
  const { worker, went, asked, shown } = await mounted(() => {
    if (!isBeside) { isBeside = true; throw NONE }
  }, [{ id: 'asleep', state: 'inactive' }, { id: 'open', state: 'active' }])
  await worker.command('show')
  assert.deepEqual([went, asked.filter(([, what]) => what === 'open').length, shown()], [['open'], 2, []], worker.logs.join('\n'))
})

test('when Orca’s command itself does not work, nobody is taken to a workspace', async () => {
  const { worker, went, shown } = await mounted(() => { throw new OrcaCommandError('no_command', 'orca: not found') }, [{ id: 'open', state: 'active' }])
  await worker.command('show')
  assert.deepEqual([went, shown().length], [[], 1])
})

test('where Orca cannot show it, as there is no workspace at all, it is said what to do', async () => {
  const { worker, shown } = await mounted(() => { throw NONE })
  await worker.command('show')
  assert.match(shown()[0], /^没能打开面板。先在 Orca 里打开一个工作区/)
  assert.ok(worker.logs.some((line) => line.includes('none is showing')), 'and why, in the log')
})
