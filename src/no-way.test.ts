/** Which of one's own sessions Orca cannot open is known before anybody presses, and why. */
import { homedir } from 'node:os'
import { assert, test } from 'orca/testing'
import { agentOf } from './agents'
import { withNoWay } from './no-way'
import type { ListedSession } from './protocol'

test('of an agent that goes on in its own folder alone: that the folder is gone, or that it is all of a disk or home; nothing of any other, nor where a workspace has it', async () => {
  const row = (kind: string, folder: string | undefined, workspace: ListedSession['workspace'] = null) => ({ id: `${kind} ${folder}`, agent: agentOf(kind), workspace, ...(folder && { space: { name: '', folder } }) }) as unknown as ListedSession
  const asked: string[] = []
  const computer = { hasFolder: async (folder: string) => (asked.push(folder), folder !== '/work/old'), isMounted: async (folder: string) => folder === '/mnt/disk' }
  const rows = [
    row('dsh', '/work/old'), row('gemini', '/work/old'), row('dsh', homedir()), row('dsh', '/mnt/disk'), row('dsh', '/work/pay'),
    row('claude', '/work/old'), row('codex', homedir()), row('dsh', '/work/old', { name: 'old', project: 'old', branch: '' }), row('dsh', undefined)
  ]
  assert.deepEqual((await withNoWay(rows, computer)).map(({ noWay }) => noWay), ['gone', 'gone', 'whole', 'whole', undefined, undefined, undefined, undefined, undefined])
  assert.deepEqual(asked.toSorted(), ['/mnt/disk', '/work/old', '/work/pay', homedir()].toSorted(), 'each folder is looked at once')
})
