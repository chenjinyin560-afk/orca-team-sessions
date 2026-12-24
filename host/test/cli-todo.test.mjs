/** `team todo` has the same three kinds as 待办 in the panel, and asks for nothing else. What the owner wants there, he said on 12-24. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runTeam } from '../cli/index.mjs'

const CAN = ['sessions.list', 'session-circle.inbox', 'accounts.short', 'cli.drafts', 'feishu.project.todo', 'feishu.project.account', 'knowledge.page', 'skills.list', 'skills.servers', 'block session-circle', 'block feishu', 'block knowledge', 'block skills']
const here = (isAdmin) => ({ me: { id: 'ann', name: '安', isAdmin }, who: '安', session: null, defect: null, isOrcaThere: true, can: CAN })
const inbox = ['shared', 'wish', 'words', 'pass', 'given', 'remind', 'admin'].map((kind, id) => ({ id, block: 'session-circle', kind, by: { id: 'bob', name: '博' }, at: Date.now(), text: `把「${kind}」共享给你`, quote: '', about: {}, isNews: false }))
const proposals = [{ isOwn: false, by: null, when: '一' }, { isOwn: false, by: { id: 'bob' }, when: '二' }, { isOwn: true, by: null, when: '三', do: '…' }]

/** @returns what it says, and what this person's Orca was asked for */
async function todo(isAdmin, answers) {
  const asked = []
  const { text } = await runTeam({ words: ['todo'], cwd: '/', from: { sessions: [] } }, {
    place: 'local', log: () => {},
    send: async ({ name }) => {
      asked.push(name)
      return { ok: true, value: { 'cli.here': here(isAdmin), 'cli.drafts': [], 'session-circle.inbox': [], 'knowledge.page': { proposals: [] }, ...answers }[name] ?? null }
    }
  })
  return { text, asked }
}

test('what an agent wrote, what a colleague shared, and for an administrator what was found at night', async () => {
  const { text, asked } = await todo(true, { 'cli.drafts': [{ name: 'd1', state: 'waiting', title: '评论 0003', who: 'Claude', at: Date.now() }, { name: 'd2', state: 'sent', title: '发过的' }], 'session-circle.inbox': inbox, 'knowledge.page': { proposals } })
  const lines = text.split('\n').filter((line) => /^\d+\. /.test(line))
  assert.equal(lines.length, 3, text)
  assert.ok(lines[0].includes('Claude 写好了，等他点：评论 0003') && lines[1].includes('博 把「shared」共享给你') && lines[2].includes('整理出 1 处知识'), text)
  assert.deepEqual(asked.toSorted(), ['cli.drafts', 'cli.here', 'knowledge.page', 'session-circle.inbox'])
})

test('a member hears nothing of what was found, and it says so when there is nothing', async () => {
  assert.match((await todo(false, { 'knowledge.page': { proposals } })).text, /^现在没有等他的事。/)
})
