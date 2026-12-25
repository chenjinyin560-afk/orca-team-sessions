import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from '../../agents'
import type { Access } from '../../protocol'
import {
  accessIn, askedToStop, beforeSaving, edited, formShown, keptShared, opened, requestOf, ROLES, rolesFor, type ShareForm, type ShareResult, shareTold, type Sharing, sharingOf, stopped, stoppingShown, stopRequest, type Target
} from './share-form'

const people = [{ id: 'ann', name: '安' }, { id: 'bob', name: '博' }, { id: 'cat', name: '陈' }]
const nobody: Access = { visibility: 'private', role: 'view', grants: [] }
/** On this person's computer only. */
const own: Target = { agent: CLAUDE, title: '我的会话', hostId: 'h1', sessionId: 'own', sharedId: null, access: nobody }
/** Shared with the whole team. */
const shared: Target = { agent: CLAUDE, title: '共享过的', hostId: 'h1', sessionId: 'own2', sharedId: 's9', access: { visibility: 'team', role: 'view', grants: [] } }
const show = (form: ShareForm, target: Target, job?: Sharing, saving = false) => formShown(form, target, people, 'ann', job, saving)
/** The worker's job that shares `target`: on its way, or with what the computer answered, or why it came to nothing. */
function sharing(target: Target, how: 'running' | ShareResult | string, access: Access = nobody): Sharing {
  const work = { kind: 'share' as const, title: target.title, hostId: target.hostId, sessionId: target.sessionId, access }
  if (how === 'running') return { state: 'running', work }
  return typeof how === 'string' ? { state: 'failed', work, failure: { text: how } } : { state: 'done', work, result: how }
}

test('a session can be shared once it is said with whom: the team, or colleagues of whom at least one is chosen', () => {
  let form = opened(own)
  assert.deepEqual([show(form, own).title, show(form, own).button, show(form, own).why], ['共享这个会话', { text: '共享', disabled: true }, '还没选给谁看。'], 'nobody is chosen for them')
  assert.equal(show(form, own).canStop, false)
  form = edited(form, { visibility: 'team' })
  assert.deepEqual([show(form, own).button, show(form, own).why], [{ text: '共享', disabled: false }, ''])
  assert.deepEqual(requestOf(form, own, undefined), { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] } })

  form = edited(form, { visibility: 'people' })
  assert.deepEqual([show(form, own).button.disabled, show(form, own).why], [true, '还没选给哪位同事看。'])
  assert.deepEqual(show(form, own).colleagues, [{ id: 'bob', name: '博', role: null }, { id: 'cat', name: '陈', role: null }], 'oneself is not among them')
  form = edited(edited(form, { grants: { bob: 'edit' } }), { grants: { cat: 'view' } })
  assert.equal(show(form, own).button.disabled, false)
  assert.deepEqual(requestOf(form, own, undefined), { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'edit' }, { userId: 'cat', role: 'view' }] } })
  form = edited(form, { grants: { bob: null, cat: null } })
  assert.deepEqual([show(form, own).button.disabled, accessIn(form, own.access).grants], [true, []], 'given and taken back is not given')
  assert.equal(formShown(form, own, [people[0]], 'ann', undefined).why, '团队里还没有别的同事。')
})

test('what was chosen for a session that did not get to the server, or is on its way, is chosen in the form that opens next; once it was shared, the record counts', () => {
  const chosen: Access = { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'edit' }, { userId: 'cat', role: 'view' }] }
  for (const how of ['running', '连不上服务器', { id: null, removed: null, changed: null }] as const) {
    assert.deepEqual(accessIn(opened(own, sharing(own, how, chosen)), own.access), chosen, JSON.stringify(how))
  }
  assert.deepEqual(opened(own, sharing(own, { id: 's9', removed: 0, changed: 0 }, chosen)).edits, {}, 'shared, and not shared any more: nothing is chosen for them')
  assert.deepEqual(opened(shared, sharing(shared, '连不上服务器', chosen)).edits, {})
})

test('what a colleague may do is the same choice for a session of every agent; of one whose past sessions Orca does not open it is said that words get in only while it is open', () => {
  assert.deepEqual(['claude', 'codex', 'dsh', 'opencode'].map((kind) => rolesFor(agentOf(kind))), Array(4).fill(ROLES))
  const { view, edit } = rolesFor(agentOf('gemini'))
  assert.deepEqual([view, edit.label], [ROLES.view, ROLES.edit.label])
  assert.match(edit.about, /这种 AI 的旧会话 Orca 开不成聊天，要你自己在 Orca 的聊天里开着它时才送得进去/)
})

test('the form keeps only what was changed in it: the rest follows the record, and what both changed is said before it is saved', () => {
  const form = edited(edited(opened(shared), { role: 'edit' }), { grants: { bob: 'view' } })
  assert.deepEqual(show(form, shared).title, '共享设置')
  // Meanwhile, on another computer of theirs: only chosen colleagues, 陈 among them.
  const elsewhere: Target = { ...shared, access: { visibility: 'people', role: 'view', grants: [{ userId: 'cat', role: 'view' }] } }
  assert.deepEqual(accessIn(form, elsewhere.access), { visibility: 'people', role: 'edit', grants: [{ userId: 'cat', role: 'view' }, { userId: 'bob', role: 'view' }] }, 'what was filled in is still there')
  const { form: told, changedElsewhere } = beforeSaving(form, elsewhere, people)
  assert.deepEqual(changedElsewhere, [], 'each changed something else')
  assert.deepEqual(requestOf(told, elsewhere, undefined), { kind: 'setAccess', id: 's9', access: { visibility: 'people', role: 'edit', grants: [{ userId: 'cat', role: 'view' }, { userId: 'bob', role: 'view' }] } })

  const both: Target = { ...shared, access: { visibility: 'team', role: 'view', grants: [{ userId: 'bob', role: 'edit' }] } }
  const mine = edited(edited(opened(shared), { visibility: 'people' }), { grants: { bob: 'view', cat: 'view' } })
  const asked = beforeSaving(mine, both, people)
  assert.deepEqual(asked.changedElsewhere, ['博 能做什么，在别处改成了“还能往里发话”，你这里选的是“只能看，也能接管”。'], 'only what both changed, and not to the same')
  assert.deepEqual(beforeSaving(asked.form, both, people).changedElsewhere, [], 'said once, the next press saves')
  assert.deepEqual(requestOf(asked.form, both, undefined), { kind: 'setAccess', id: 's9', access: { visibility: 'people', role: 'view', grants: [{ userId: 'bob', role: 'view' }, { userId: 'cat', role: 'view' }] } }, 'and sends what was filled in')

  const others: Target = { ...shared, access: { visibility: 'people', role: 'edit', grants: [] } }
  assert.deepEqual(beforeSaving(edited(opened(shared), { visibility: 'team', role: 'view' }), others, people).changedElsewhere, [
    '“给谁看”在别处改成了“指定同事”，你这里选的是“全团队”。', '全团队能做什么，在别处改成了“还能往里发话”，你这里选的是“只能看，也能接管”。'
  ])
})

test('its owner decides whether to share a session whose .env is gone, and reads what sharing left out or behind', () => {
  const form = edited(opened(own), { visibility: 'team' })
  assert.equal(show(form, own).envWarning, null)
  // The computer shared nothing, and says so; the worker keeps that until it is read, also while the panel is closed.
  const asked = sharing(own, { id: null, removed: 0, changed: 0 })
  assert.match(show(form, own, asked).envWarning!.title, /\.env 已经读不到，里面的密码可能认不出来/)
  assert.deepEqual(show(form, own, asked).button, { text: '仍然共享', disabled: false })
  assert.deepEqual(requestOf(form, own, asked), { kind: 'share', title: '我的会话', hostId: 'h1', sessionId: 'own', access: { visibility: 'team', role: 'view', grants: [] }, confirmed: true })
  assert.deepEqual(shareTold('我的会话', asked.result!), { told: '', caution: '「我的会话」还没有共享：它的项目文件夹不在了，.env 已经读不到，里面的密码可能认不出来。还要共享的话，再点一次“共享”。' }, 'nobody is told that it is shared')

  assert.deepEqual(shareTold('我的会话', { id: 's2', removed: 2, changed: 1 }), { told: '已共享「我的会话」，去掉了 2 处密钥或账号信息。', caution: '' })
  assert.deepEqual(shareTold('我的会话', { id: 's2', removed: 0, changed: 0 }), { told: '已共享「我的会话」。', caution: '' })
  assert.equal('confirmed' in requestOf(form, own, sharing(own, { id: 's2', removed: 0, changed: 0 })), false, 'what was shared once and is not any more is asked about anew')

  // The program on that computer is from before it looked for the `.env`: nobody knows whether it is gone.
  const old = sharing(own, { id: null, removed: 0, changed: 0, oldProgram: true })
  assert.match(show(form, own, old).envWarning!.title, /^那台电脑上的程序是旧版，不会先检查项目的 \.env/)
  assert.deepEqual(requestOf(form, own, old), requestOf(form, own, asked), 'its owner decides all the same')

  // What the agent keeps of its account is there and cannot be read: that has nothing to do with the project.
  const unread = sharing(own, { id: null, removed: 0, changed: 0, accountUnread: true })
  assert.match(show(form, own, unread).envWarning!.title, /^记着这个 AI 工具账号的文件读不了/)
  assert.match(shareTold('我的会话', unread.result!).caution, /^「我的会话」还没有共享：那台电脑上有个记着这个 AI 工具账号的文件读不了/)
  assert.deepEqual(requestOf(form, own, unread), requestOf(form, own, asked))

  // Stored by the team's rules, for its owner alone: it was uploaded without anyone being asked.
  const stored: Target = { ...own, title: '以前存的', sharedId: 's8', envMissing: true }
  const opening = edited(opened(stored), { visibility: 'team' })
  assert.deepEqual([show(opening, stored).title, show(opening, stored).button.text, Boolean(show(opening, stored).envWarning)], ['共享这个会话', '仍然共享', true])
  assert.deepEqual(requestOf(opening, stored, undefined), { kind: 'setAccess', id: 's8', access: { visibility: 'team', role: 'view', grants: [] } })
  assert.equal(show(opened(shared), { ...shared, envMissing: true }).envWarning, null, 'whoever shares it already has decided')
})

test('one of which the server still has something from before is shared from its computer as it is now, and what is stored goes by its own name (item 7)', () => {
  const left: Target = { ...own, stored: 's8' }
  const form = edited(opened(left), { visibility: 'team' })
  assert.deepEqual([requestOf(form, left, undefined).kind, show(form, left).canForget, show(opened(own), own).canForget], ['share', true, false])
  assert.deepEqual(stopRequest(left), { kind: 'remove', id: 's8', ifPrivate: true })
})

test('says that a session is being uploaded, or why it was not, only in the form of that session', () => {
  const other: Target = { ...own, title: '另一个', sessionId: 'own3' }
  const jobs = [
    { state: 'done' as const, work: { kind: 'takeOver', id: 'own', workspaceId: 'w1' } }, sharing(own, 'running'),
    sharing(other, '没有共享成功：那台电脑现在没有连上'), { state: 'running' as const, work: { kind: 'say', id: 'own', text: '在吗' } }
  ]
  assert.deepEqual([sharingOf(jobs, own)?.state, sharingOf(jobs, other)?.state, sharingOf(jobs, shared)], ['running', 'failed', undefined])

  const form = edited(opened(own), { visibility: 'team' })
  const uploading = show(form, own, sharingOf(jobs, own))
  assert.deepEqual([uploading.button, uploading.uploading], [{ text: '正在上传…', disabled: true }, '正在上传，长的会话要等一会儿。可以先去做别的，传完会告诉你。'])
  const failed = show(form, other, sharingOf(jobs, other))
  assert.deepEqual([failed.button, failed.uploading, failed.problem], [{ text: '共享', disabled: false }, '', '没有共享成功：那台电脑现在没有连上'], 'said where it was asked for, and it can be tried again')
  const idle = show(opened(shared), shared, sharingOf(jobs, shared))
  assert.deepEqual([idle.button, idle.uploading, idle.problem, idle.canStop], [{ text: '保存', disabled: false }, '', '', true], 'another one’s form says nothing of it, and can be used')
  const saving = show(opened(shared), shared, undefined, true)
  assert.deepEqual([saving.button, saving.uploading, saving.canStop], [{ text: '正在保存…', disabled: true }, '', false])
})

test('before a session stops being shared, says that it is deleted from the server, and what colleagues have of it all the same', () => {
  const form = askedToStop(opened(shared))
  assert.equal(stoppingShown(opened(shared), shared), null, 'asking comes first')
  assert.deepEqual(stoppingShown(form, shared), { name: '停止共享', text: '停止共享会从团队服务器删掉这个会话，你电脑上的不受影响。', stays: '同事已经接管走的，收不回来。里面要是有密码，请把密码改掉。' })
  assert.deepEqual(stopRequest(shared), { kind: 'setAccess', id: 's9', access: { visibility: 'private', role: 'view', grants: [] } })
  assert.equal(stopped(shared), '已停止共享「共享过的」，同事不能再看了。服务器上的那份已经删掉。')
  assert.equal(stoppingShown(keptShared(form), shared), null, 'after thinking better of it')
})

test('one that is on the server for its owner alone, from the time when servers stored them by themselves, can be deleted there', () => {
  const stored: Target = { ...shared, access: { ...shared.access, visibility: 'private' } }
  assert.deepEqual(stoppingShown(askedToStop(opened(stored)), stored)?.text, '服务器上的这一份马上删掉。它现在只有你自己看得到。你电脑上的会话不受影响。')
  assert.deepEqual(stopRequest(stored), { kind: 'remove', id: 's9', ifPrivate: true }, 'unless it was shared meanwhile')
  assert.equal(stopped(stored), '已从服务器删掉「共享过的」。你电脑上的不受影响。')
})
