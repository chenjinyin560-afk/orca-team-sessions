/** The whole way of a command on the computer that Orca runs on: the small program, the door, and what Orca is asked for. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const HOME = await mkdtemp(path.join(tmpdir(), 'team-door-'))
after(() => rm(HOME, { recursive: true, force: true }))
// Where the door is noted down is below the home folder, which is read once.
Object.assign(process.env, { HOME, USERPROFILE: HOME })
const { openDoor } = await import('../cli/door.mjs')

const REF = { space: 'space', type: 'issue', id: '5012345', number: '5012345' }
const PAGE = { ...REF, title: '登录闪退', space: 'space' }

test('a picture of some megabytes that goes along with a draft gets there whole', async () => {
  const drafts = []
  const answers = {
    'cli.here': { me: { id: 'u', name: '小李' }, who: '小李的 Claude', isOrcaThere: true, defect: null, session: null, news: [], can: ['feishu.project.defect', 'cli.defect.find', 'cli.defect.send', 'cli.defects', 'cli.defect.attach'] },
    'cli.defect.find': [PAGE], 'feishu.project.defect': PAGE
  }
  const close = await openDoor({ place: 'local', log: () => {}, send: async ({ name, input }) => {
    if (name === 'cli.draft') drafts.push(input)
    return name === 'cli.draft' ? { ok: true, value: { name: '1', title: '传文件', effects: [], at: '待办' } } : name in answers ? { ok: true, value: answers[name] } : { ok: false, kind: 'failed', text: `没有准备 ${name}` }
  } })
  try {
    const data = [2.5, 9.5].map((megabytes) => randomBytes(megabytes * 1024 * 1024))
    await Promise.all(data.map((one, nth) => writeFile(path.join(HOME, `${nth}.png`), one)))
    const program = fileURLToPath(new URL('../cli/team.mjs', import.meta.url))
    const { stdout } = await promisify(execFile)(process.execPath, [program, 'defect', 'attach', '5012345', '0.png', '1.png'], { cwd: HOME, env: process.env })
    assert.equal(drafts.length, 1, stdout)
    assert.deepEqual(drafts[0].files.map(({ name, data: sent }) => [name, Buffer.from(sent, 'base64').equals(data[Number(name[0])])]), [['0.png', true], ['1.png', true]])
  } finally {
    close()
  }
})
