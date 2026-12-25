import { assert, test } from 'orca/testing'
import { agentOf, CLAUDE } from '../../agents'
import { toldBefore } from './before-sharing'
import { boxOf, canSend, draftNote, draftOpened, draftTyped, isWritable, keyFor, MAX_LENGTH, sendsOn, tooLong, withDraft, withWordsBack, type Written } from './composer'
import type { NoBox } from '../../protocol'

const bobs: Written = { agent: CLAUDE, owner: '博', mine: false, state: 'idle', composer: { kind: 'direct' } }
const own: Written = { agent: CLAUDE, owner: '安', mine: true, state: 'idle', composer: { kind: 'own' } }
const box = (session: Written, draft = '') => boxOf(session, draft)
const no = (why: NoBox, rest: Partial<Written> = {}, draft = '') => box({ ...bobs, ...rest, composer: { kind: 'none', why } }, draft)

test('the box says whose agent a message goes to, and what becomes of it there', () => {
  assert.deepEqual(box(own), { kind: 'box', placeholder: '写一句话，回车发送，Shift+回车换行', line: '会送进你的 Claude。', about: '', warning: '' })
  assert.deepEqual(box(bobs), {
    kind: 'box', placeholder: '写一句话，回车发送，Shift+回车换行', line: '会送进 博 的 Claude，用他的电脑和额度。', about: '以你的名字发出。它会不会先问他，这里看不出来。', warning: ''
  })

  const line = (session: Written) => {
    const shown = box(session)
    return shown.kind === 'box' && shown.line
  }
  assert.equal(line({ ...own, state: 'working' }), 'Claude 正在干活，可能要等它停下来才送进去。')
  assert.equal(line({ ...own, state: 'working', inChat: true }), 'Claude 忙完这一步就会看到。', 'a chat of Orca’s takes it at once')
  assert.equal(line({ ...own, state: 'closed' }), '会送进你的 Claude。', 'that it is closed makes no difference: it goes on by itself')
  assert.equal(line({ ...bobs, state: 'closed' }), '会送进 博 的 Claude，用他的电脑和额度。')
  assert.equal(line({ ...bobs, state: 'closed', lastState: 'working' }), '那台电脑没连上，现在送不到。', 'as it did not say that nothing brings it there later')
  assert.equal(line({ ...bobs, state: 'working', queues: true }), '会送进 博 的 Claude，用他的电脑和额度。这一轮做完以后，按顺序送进去。')
  assert.equal(line({ ...bobs, waitsForOwner: true }), '博 停止了智能体。发出去先排着，等他点“继续”才会送进去。')
})

test('whoever writes more than one line reads before they send it that a terminal gets one', () => {
  const warned = (session: Written, draft: string) => {
    const shown = box(session, draft)
    return shown.kind === 'box' && shown.warning
  }
  assert.equal(warned(own, 'if ok:\n    run()'), '发到终端里，换行会变成空格。')
  assert.equal(warned(bobs, '一\n二'), '发到终端里，换行会变成空格。')
  assert.equal(warned(own, '只有一行\n'), '', 'a line break at the end is not sent')
  assert.equal(warned({ ...own, inChat: true }, '一\n二'), '', 'a chat of Orca’s keeps the lines')
})

test('where nothing can be written there is no box, and it says why and what to do about it', () => {
  assert.deepEqual(no('view'), { kind: 'none', text: '只能看。要发话，请 博 在共享设置里选“还能往里发话”。' })
  assert.deepEqual(no('waiting', { state: 'waiting' }), { kind: 'none', text: '只有 博 本人能确认，别人不能替他点，也不能往里发话。' })
  assert.deepEqual(no('waiting', { state: 'waiting' }, '写了一半'), { kind: 'none', text: '只有 博 本人能确认，别人不能替他点，也不能往里发话。你写了一半的话还留着。' })
  const doing = { name: 'AskUserQuestion', about: '' }
  assert.deepEqual(no('waiting', { state: 'waiting', doing }), { kind: 'none', text: '只有 博 本人能回答，别人不能替他选，也不能往里发话。知道答案的话，直接告诉他。' })
  assert.deepEqual(no('waiting', { state: 'waiting', mine: true, owner: '安' }), { kind: 'none', text: '到你的会话里确认之后，才能往里发话。' })
  assert.deepEqual(no('left', {}, '写了一半'), { kind: 'none', text: '博 已经离开团队，这个会话停在这里了。你能看；想在自己的电脑上接着做，点上面的“接管”。' }, 'nobody is there to be asked, and nothing will be sent')
  assert.deepEqual(no('disconnected'), { kind: 'none', text: '那台电脑已经断开，话送不到。要发的话，请 博 重新连接那台电脑。' })
  assert.deepEqual(no('disconnected', { mine: true }), { kind: 'none', text: '那台电脑已经断开，话送不到。要发的话，先在“设置和成员 → 我的电脑”里重新连接它。' })
  assert.deepEqual(no('outside', { mine: true }, '写了一半'), {
    kind: 'none', text: '在 Orca 的工作区里没找到这个会话，话送不进去。开在浮动工作区或者别的窗口里的，先在那里关掉，再到一个普通工作区的终端里运行 claude --resume 打开。本来就在普通工作区里的，先看 Orca 设置的“智能体”里“智能体状态钩子”（Agent status hooks）开着没有，再把这个会话关掉重开。你写了一半的话还留着。'
  })
  assert.deepEqual(no('several', { mine: true }), { kind: 'none', text: '这个会话在 Orca 里开着不止一处，不知道该送到哪一处。先关掉多余的再发。' })
})

test('the box names the agent of its session, whichever that is; where words get in only from a chat it says so before anybody types, and who can open that', () => {
  const codex = { agent: agentOf('codex') }
  const shown = box({ ...bobs, ...codex, state: 'working' })
  assert.ok(shown.kind === 'box')
  assert.equal(shown.line, '会送进 博 的 Codex，用他的电脑和额度。Codex 忙完这一步就会看到。')
  assert.deepEqual(no('terminal', codex), { kind: 'none', text: '这个 Codex 会话正开在终端里，话送不进终端里的 Codex。请 博 关掉那个终端以后就能往里发话，它会自己在 Orca 的聊天里接着。' })
  assert.deepEqual(no('terminal', { ...codex, mine: true }, '写了一半'), { kind: 'none', text: '这个 Codex 会话正开在终端里，话送不进终端里的 Codex。关掉那个终端以后就能往里发话，它会自己在 Orca 的聊天里接着。你写了一半的话还留着。' })
  assert.deepEqual(no('far', { ...codex, mine: true }), { kind: 'none', text: '这个 Codex 会话在经 SSH 或 WSL 连着的电脑上，Orca 在那里只能给它开终端，话从这里送不进去。直接到那个终端里说。' })
  assert.deepEqual(no('agent', { agent: agentOf('gemini') }), { kind: 'none', text: '这个 Gemini 会话现在只能看：要 博 在 Orca 的聊天里开着它，话才送得进去。' })
})

test('the box says whether the agent there asks its owner first: in the words that the owner read before they shared it, as far as that is known now', () => {
  const asks = (about: Partial<Written>) => {
    const shown = box({ ...bobs, ...about })
    return shown.kind === 'box' && shown.about.replace('以你的名字发出。', '')
  }
  assert.deepEqual(['bypassPermissions', 'default', 'dontAsk'].map((mode) => asks({ mode })), ['它会直接做，不问他。', '它运行命令、改文件以前一般会先问他。', '它不会先问他，他没有提前允许的就不做。'])
  for (const mode of ['bypassPermissions', 'auto', 'acceptEdits', 'default', 'plan', 'dontAsk']) {
    const { acts } = toldBefore(CLAUDE, { access: { visibility: 'team', role: 'edit' }, colleagues: [] }, { isOpen: true, mode })
    assert.equal(asks({ mode }), acts.split('；')[1].replaceAll('你', '他'), mode)
  }
  assert.equal(asks({ state: 'closed', mode: null }), '会话现在关着，打开以后它问不问他，看他的 Orca 怎么设。')
  assert.equal(asks({ state: 'closed', lastState: 'working' }), '它会不会先问他，这里看不出来。', 'nobody knows whether it is open')
})

test('whether something can be written into a session is known without looking at its box', () => {
  assert.deepEqual([own, { ...own, composer: { kind: 'none' as const, why: 'outside' as const } }, { ...own, composer: undefined }].map(isWritable), [true, false, false])
})

test('one’s own session whose folder is gone says so before anything is written, and what to do', () => {
  const closed: Written = { ...own, state: 'closed', needsPlace: true }
  assert.match((box(closed, '写了一半') as { text: string }).text, /^这个会话没开着，它原来的文件夹不在了.*你写了一半的话还留着。$/)
  assert.deepEqual([box({ ...closed, state: 'idle' }).kind, box({ ...closed, needsPlace: false }).kind], ['box', 'box'], 'once it is open')
})

test('Enter alone sends, in one’s own session and in a colleague’s, unless the other key was chosen; the box says which key it is, and that words wait while its agent waits for one', () => {
  const key = { key: 'Enter', ctrlKey: false, metaKey: false, isComposing: false }
  assert.deepEqual([keyFor(), keyFor('enter'), keyFor('mod-enter')], ['Enter', 'Enter', 'Ctrl+Enter'])
  assert.deepEqual([key, { ...key, shiftKey: true }, { ...key, altKey: true }, { ...key, isComposing: true }, { ...key, ctrlKey: true }].map((one) => sendsOn(one, 'Enter')), [true, false, false, false, true])
  assert.equal((box({ ...own, sendsWith: 'mod-enter' }) as { placeholder: string }).placeholder, '写一句话，Ctrl+回车发送')
  assert.equal((box({ ...own, state: 'waiting', composer: { kind: 'own', waits: true } }) as { line: string }).line, '它在等你批准。写了先排着，你处理完它就送进去。')
})

test('where Ctrl+Enter was chosen, Enter alone does not send; and no key does while a Chinese word is being picked', () => {
  const sends = (event: Parameters<typeof sendsOn>[0]) => sendsOn(event, 'Ctrl+Enter')
  const key = { key: 'Enter', ctrlKey: false, metaKey: false, isComposing: false }
  assert.equal(sends({ ...key, ctrlKey: true }), true)
  assert.equal(sends({ ...key, metaKey: true }), true, 'Cmd+Enter on a Mac')
  assert.equal(sends(key), false, 'a new line')
  assert.equal(sends({ ...key, ctrlKey: true, isComposing: true }), false)
  assert.equal(sends({ ...key, isComposing: true }), false)
  assert.equal(sends({ ...key, key: 'a', ctrlKey: true }), false)
})

test('a draft waits in the session it was written in, and says so when it is found there again', () => {
  let drafts = withDraft({}, 's1', '给第一个的话')
  assert.deepEqual([draftOpened(drafts.s2), draftNote(draftOpened(drafts.s2))], [{ text: '', fromBefore: false }, ''], 'another session begins empty')
  const kept = draftOpened(drafts.s1)
  assert.deepEqual([kept, draftNote(kept)], [{ text: '给第一个的话', fromBefore: true }, '这是你上次写了没发的话。'])
  assert.deepEqual([draftTyped('给第一个的话，再加一句'), draftNote(draftTyped('改了'))], [{ text: '给第一个的话，再加一句', fromBefore: false }, ''])
  drafts = withDraft(withDraft(drafts, 's2', '另一句'), 's1', '')
  assert.deepEqual(drafts, { s2: '另一句' }, 'what was emptied is not kept')
})

test('only words can be sent, and not too many of them, which says how many: nothing is cut off without a word', () => {
  assert.deepEqual([canSend('在吗'), canSend('  \n '), canSend('在'.repeat(MAX_LENGTH)), canSend('在'.repeat(MAX_LENGTH + 1))], [true, false, true, false])
  assert.deepEqual([tooLong('在'.repeat(MAX_LENGTH)), tooLong('在'.repeat(MAX_LENGTH + 3_200))], ['', '超过一万字了，多了 3200 个字。删掉一些才能发。'])
})

test('words that come back into the box stand under what was typed there meanwhile', () => {
  assert.deepEqual([withWordsBack('', '在吗'), withWordsBack(' \n', '在吗'), withWordsBack('在吗\n', '在吗'), withWordsBack('还有一句\n', '在吗')], ['在吗', '在吗', '在吗', '还有一句\n\n在吗'])
})
