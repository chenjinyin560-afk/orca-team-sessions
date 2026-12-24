/** What a press on the plugin's name in the status bar asks of Orca. */
import { readFileSync } from 'node:fs'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { OrcaCommandError } from './orca-command'
import { PANEL, showsPanel, type Listed } from './show-panel'

const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')) as {
  contributes: { panels: { id: string }[]; commands: { id: string }[]; statusBarItems: { command?: string }[] }
}

/** A worker that has nothing but this, and an Orca whose command line answers `open`. */
async function mounted(open: () => unknown) {
  const asked: string[][] = []
  const ask = (async (...words: string[]) => {
    asked.push(words)
    if (words[1] === 'open') return open()
    return { plugins: [{ pluginKey: 'other.notes', status: 'running' }, { pluginKey: 'acme.team-sessions', status: 'disabled' }, { pluginKey: 'dev.team-sessions', status: 'running' }] } satisfies Listed
  }) as Parameters<typeof showsPanel>[1]
  const host = mockHost()
  const worker = await mountWorker({ default: (orca) => showsPanel(orca, ask) }, { host })
  return { worker, host, asked, shown: () => host.calls.filter(({ method }) => method === 'notifications.show').map(({ params }) => (params as { body: string }).body) }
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

test('where Orca cannot show it, it is said what to do', async () => {
  const { worker, shown } = await mounted(() => { throw new OrcaCommandError('invalid_argument', 'Orca shows plugin panels beside an open workspace, and none is showing') })
  await worker.command('show')
  assert.match(shown()[0], /^没能打开面板。先在 Orca 里打开一个工作区/)
  assert.ok(worker.logs.some((line) => line.includes('none is showing')), 'and why, in the log')
})
