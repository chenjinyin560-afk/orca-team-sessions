/** What stands in the form before a session is shared: true of what is chosen, and no more of whether the agent asks than is known. */
import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from '../../agents'
import type { Asking, Role } from '../../protocol'
import { toldBefore } from './before-sharing'

const open = (mode: string): Asking => ({ isOpen: true, mode })
const colleagues = (...given: [name: string, role: Role | null][]) => given.map(([name, role]) => ({ id: name, name, role }))
const people = (given: [name: string, role: Role | null][], asking: Asking | null | undefined) => toldBefore(CLAUDE, { access: { visibility: 'people', role: 'view' }, colleagues: colleagues(...given) }, asking)
const team = (role: Role, agent = CLAUDE) => toldBefore(agent, { access: { visibility: 'team', role }, colleagues: colleagues(['小王', 'edit']) }, open('default'))

test('says that all of it can be read, also what is said from now on, and for the whole team also by who joins later', () => {
  assert.deepEqual([people([['小王', 'view']], undefined).seen, team('view').seen], ['他们看得到整段对话，以后说的也看得到。', '大家看得到整段对话，以后说的也看得到，以后加入团队的人也一样。'])
  assert.deepEqual([people([['小王', 'view']], undefined).acts, team('view').acts, people([['小王', 'view']], undefined).more], ['', '', []], 'nobody may write: nothing about that')
  assert.equal(team('view').left, '里面有它读过的文件和命令的输出，密钥和密码会先去掉，但不保证一个不漏：很敏感的请不要共享。')
})

test('says who has this person’s own agent work, where and at whose cost, and whether it asks first', () => {
  assert.equal(people([['小王', 'edit'], ['小周', 'view'], ['小林', null]], open('bypassPermissions')).acts, '小王说一句，你的 Claude 就在你的电脑上动手，用你的额度；它会直接做，不问你。')
  assert.equal(team('edit').acts, '谁说一句，你的 Claude 就在你的电脑上动手，用你的额度；它运行命令、改文件以前一般会先问你。')
  assert.ok(team('edit', agentOf('codex')).acts.startsWith('谁说一句，你的 Codex 就在你的电脑上动手，'), 'whichever agent it is')
  for (const told of [people([['小王', 'edit']], open('bypassPermissions')), team('edit')]) {
    const sentences = [told.seen, told.left, told.acts].join('').match(/。/g)
    assert.equal(sentences?.length, 3)
  }
})

test('what is not known is said to be not known, and where to look for it: a mode that nobody here knows, a computer that does not say, a session that is closed', () => {
  const acts = (asking: Asking | null | undefined) => people([['小王', 'edit']], asking).acts.split('；')[1]
  assert.deepEqual([acts(open('')), acts(open('somethingNew')), acts(null)], Array(3).fill('它会不会先问你，这里看不出来。'))
  assert.equal(acts({ isOpen: false, mode: 'default' }), '会话现在关着，打开以后它问不问你，看你的 Orca 怎么设。', 'Orca opens it as it is set by then')
  assert.equal(acts(undefined), '正在看它会不会先问你……')
  const more = (asking: Asking | null) => people([['小王', 'edit']], asking).more
  assert.ok(more(null).at(-1)!.includes('Orca 的“设置 → 智能体”') && more(null).length === 1)
  // Found with the real Claude Code 2.1.358: with nothing chosen for it, it seldom asks. Only one of the choices there has it ask.
  assert.ok(more(null).at(-1)!.endsWith('“替我批准”和“各智能体自己的设置”多半也不问。要它先问你，选“请求批准”，再重新打开这个会话。'), more(null).at(-1))
  assert.ok(more(open('plan'))[0].includes('看的是最近一次有人在这个会话里说话时的设置'))
  assert.ok(more(open('plan'))[0].includes('要换，在它的终端里按 Shift+Tab；') && more({ ...open('plan'), inChat: true })[0].includes('要换，在它的聊天里，到输入框那里选权限；'), 'where it is chosen, by where it runs')
})
