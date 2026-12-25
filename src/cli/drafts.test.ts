/** What agents write down for a person: that it is sent as they saw it, that nothing is sent twice or gets lost, and what of it another computer hears. */
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Answer } from '../protocol'
import { storageLikeOrcas } from '../worker/testing'
import { AgentDrafts, type By } from './drafts'

type Asked = { name: string; input: any }
const REF = { space: 'space', number: '5012340003' }
const PAGE = { ...REF, title: '登录报错', severity: '一般', waits: [{ key: 'zhou', name: '小周' }], roles: [{ name: '测试', people: [{ key: 'wang', name: '小王' }] }], link: 'https://example.com/5012340003', noteMark: 'm' }
const HERE: By = { who: '小李的 Claude', agent: null, sourceId: 's-here', hostId: null, session: null }
const FAR: By = { who: '小李的 Codex', agent: null, sourceId: 's-far', hostId: 'h-far', session: null }
const fileOf = (name: string) => ({ name, data: Buffer.from(`what is in ${name}`).toString('base64') })
const UNSURE: Answer<never> = { ok: false, kind: 'unsure', text: '没等到飞书的回答' }

type Written = Answer<unknown> | null | (() => Answer<unknown> | Promise<Answer<unknown>>)
/** Drafts on this storage, with a Feishu that answers a write as `writes` says, one after the other, and `null` never. `who`: whose login it is. */
function begin(from = storageLikeOrcas(), writes: Written[] = [], who: { login: string | null } = { login: 'team 小李' }) {
  const written: Asked[] = []
  const orca = { ...from.orca, host: { call: async () => null } } as unknown as OrcaWorkerApi
  const drafts = new AgentDrafts({
    orca, login: () => who.login, changed: () => {}, ended: () => {},
    ask: async (name, input = {}) => {
      if (name === 'feishu.project.defect') return { ok: true, value: PAGE }
      if (name === 'cli.defect.moves') return { ok: true, value: { from: { key: 'open', name: 'Open' }, moves: [{ id: 'm1', to: { key: 'fixed', name: 'Fixed' } }] } }
      if (name === 'cli.defect.draft') return { ok: true, value: { iterations: [], severities: [], asks: [] } }
      if (name === 'feishu.project.spaces') return { ok: true, value: { chosen: [{ key: 'space', name: '登录' }], others: [] } }
      if (name === 'cli.defect.find') return { ok: true, value: (input as { typed: string }).typed.endsWith(REF.number) ? [{ ...REF, title: PAGE.title }] : [] }
      written.push({ name, input })
      const next = writes.shift()
      const answer = typeof next === 'function' ? await next() : next !== undefined ? next : { ok: true as const, value: name === 'cli.defect.attach' ? {} : { outcome: 'moved', to: 'Fixed', waits: [], told: [] } }
      return answer ?? new Promise(() => {})
    }
  })
  const only = async () => (await drafts.shown())[0]
  const put = (kind: string, given: object, by = HERE) => drafts.put({ kind, params: { ref: REF }, ...given } as never, by)
  return { from, drafts, written, only, put, namesSent: () => written.map(({ input }) => (input.files ?? []).map(({ name }: { name: string }) => name)) }
}

test('a word that this person has changed is sent as it stands before them, with every part of a picture', async () => {
  const { drafts, only, put, written } = begin()
  await put('defect.write', { text: '看\u200b这里 \u{1f469}\u200d\u{1f4bb}' })
  const shown = await only()
  assert.equal(shown.text, '看这里 \u{1f469}\u200d\u{1f4bb}', 'what nobody sees has gone before it is shown')
  await assert.rejects(drafts.send(shown.id, { seal: shown.seal, text: '好\u200b的' }), /看不见的字/)
  const text = '好的 \u{1f468}\u{1f3fd}\u200d\u{1f680}'
  assert.equal((await drafts.send(shown.id, { seal: shown.seal, text })).state, 'sent')
  assert.deepEqual(written.map(({ input }) => input.text), [text])
})

test('of three files, the one that nobody heard of is asked about alone, and the third still waits', async () => {
  const { drafts, only, put, namesSent } = begin(undefined, [{ ok: true, value: {} }, UNSURE])
  await put('defect.attach', { files: ['a.log', 'b.log', 'c.log'].map(fileOf) })
  const shown = await only()
  await drafts.send(shown.id, { seal: shown.seal, text: '' })
  const unsure = await only()
  assert.deepEqual([unsure.state, unsure.facts.map(({ name, value }) => `${name}：${value}`)], ['unsure', ['已经在单子上，不再传：a.log', '不知道传上去没有：b.log', '还没有传：c.log']])
  await drafts.settle(unsure.id, { seal: unsure.seal, isSent: true })
  const waits = await only()
  assert.deepEqual([waits.state, waits.title], ['waiting', '给 …0003 传 1 个附件'])
  assert.equal((await drafts.send(waits.id, { seal: waits.seal, text: '' })).state, 'sent')
  assert.deepEqual(namesSent(), [['a.log'], ['b.log'], ['c.log']])
})

test('what turned out not to be there is sent again, and what is there is not', async () => {
  const { drafts, only, put, namesSent } = begin(undefined, [{ ok: true, value: {} }, UNSURE])
  await put('defect.attach', { text: '两张图', files: ['a.png', 'b.png', 'c.log'].map(fileOf) })
  const shown = await only()
  await drafts.send(shown.id, { seal: shown.seal, text: '两张图' })
  const unsure = await only()
  await drafts.settle(unsure.id, { seal: unsure.seal, isSent: false })
  const failed = await only()
  assert.deepEqual([failed.state, failed.text], ['failed', ''])
  await drafts.send(failed.id, { seal: failed.seal, text: '' })
  assert.deepEqual(namesSent(), [['a.png', 'b.png'], ['c.log'], ['c.log']])
})

test('when Orca is closed while the second file is on its way, it is known afterwards which one that was', async () => {
  const before = begin(undefined, [{ ok: true, value: {} }, null])
  await before.put('defect.attach', { files: ['a.log', 'b.log', 'c.log'].map(fileOf) })
  const shown = await before.only()
  void before.drafts.send(shown.id, { seal: shown.seal, text: '' })
  while (before.written.length < 2) await new Promise((resolve) => setTimeout(resolve, 5))
  const { drafts, only } = begin(before.from)
  const unsure = await only()
  assert.deepEqual([unsure.state, unsure.facts.map(({ value }) => value)], ['unsure', ['a.log', 'b.log', 'c.log']])
  await drafts.settle(unsure.id, { seal: unsure.seal, isSent: true })
  assert.deepEqual((await only()).facts.map(({ value }) => value), ['a.log、b.log'])
})

test('a comment that nobody heard of does not take the status with it', async () => {
  const { drafts, only, put, written } = begin(undefined, [UNSURE])
  await put('defect.write', { text: '改好了', params: { ref: REF, move: { id: 'm1', filled: [] } } })
  const shown = await only()
  await drafts.send(shown.id, { seal: shown.seal, text: '改好了' })
  const unsure = await only()
  assert.match(unsure.why!, /评论写上去没有，不知道；状态还没有改/)
  await drafts.settle(unsure.id, { seal: unsure.seal, isSent: true })
  const waits = await only()
  assert.deepEqual([waits.state, waits.text, waits.press], ['waiting', '', '改成 Fixed'])
  assert.equal((await drafts.send(waits.id, { seal: waits.seal, text: '' })).state, 'sent')
  assert.deepEqual(written.map(({ input }) => input.do), ['say', 'move'])
})

test('that words are kept is said once they are on the disk, and that they are not as well', async () => {
  const from = storageLikeOrcas()
  const { drafts, only, put } = begin(from)
  await put('defect.write', { text: '原来的字' })
  const { id, seal } = await only()
  await drafts.type(id, { seal, text: '改过的字' })
  assert.equal((await begin(from).only()).typed, '改过的字')
  from.state.isFull = true
  await assert.rejects(drafts.type(id, { seal, text: '再改' }), /没有存下来/)
  assert.equal((await only()).typed, '再改', 'as long as Orca is open they are there')
})

test('another computer hears how its drafts are, and no word of them: also not of what this person had made of one from here that it took the place of', async () => {
  const { drafts, only, put } = begin()
  await put('defect.write', { text: '本机的 AI 写的' })
  const here = await only()
  await drafts.type(here.id, { seal: here.seal, text: '他改过、没有发的字' })
  assert.deepEqual(await drafts.far('h-far'), [], 'one from here is not told of there')
  const { name } = await put('defect.write', { text: '那台电脑上的 AI 写的' }, FAR)
  const [far, ...others] = await drafts.far('h-far')
  assert.deepEqual([others, Object.keys(far).sort(), far.name, far.state], [[], ['at', 'name', 'state', 'title', 'who'], name, 'waiting'])
  const now = await only()
  assert.equal(now.typedBefore, '他改过、没有发的字', 'in the panel it is there still')
  await drafts.type(now.id, { seal: now.seal, text: '最后这样发', isChosen: true })
  await drafts.send(now.id, { seal: now.seal, text: '最后这样发' })
  const told = JSON.stringify([await drafts.far('h-far'), await drafts.newsFor(FAR)])
  assert.match(told, /"isChanged":true.*他改过几个字/)
  assert.equal(/没有发的字|最后这样发|AI 写的/.test(told), false, told)
})

test('who leaves the team while a comment is on its way has nothing more written, and no draft comes back', async () => {
  const who = { login: 'team 小李' as string | null }
  let arrived = () => {}
  const from = storageLikeOrcas()
  const { drafts, only, put, written } = begin(from, [() => new Promise((resolve) => { arrived = () => resolve({ ok: true, value: { outcome: 'said', told: [] } }) })], who)
  await put('defect.write', { text: '改好了', params: { ref: REF, move: { id: 'm1', filled: [] } } })
  const shown = await only()
  const sending = drafts.send(shown.id, { seal: shown.seal, text: '改好了' }).catch((error: Error) => error)
  while (written.length < 1) await new Promise((resolve) => setTimeout(resolve, 5))
  who.login = null
  await drafts.clear()
  arrived()
  await sending
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(written.map(({ input }) => input.do), ['say'], 'the status is not changed any more')
  assert.deepEqual([...from.state.kept.keys()].filter((key) => key.startsWith('agent-draft ')), [])
})

test('why somebody does not want a draft is for the session here that they said it of, and not for the list on another computer', async () => {
  const { drafts, only, put } = begin()
  await put('defect.write', { text: '本机的 AI 写的' })
  await put('defect.write', { text: '那台电脑上的 AI 写的' }, FAR)
  const both = await only()
  await drafts.drop(both.id, { seal: both.seal, why: '跟我在本机说的不一样' })
  const far = JSON.stringify([await drafts.far('h-far'), await drafts.newsFor(FAR)])
  assert.equal(/不一样/.test(far), false, far)
  assert.match((await drafts.newsFor(HERE))[0].text, /跟我在本机说的不一样/)
  // Of one that is all from there, the reason is for the agent that wrote it.
  await put('defect.write', { text: '又写了一次' }, FAR)
  const its = await only()
  await drafts.drop(its.id, { seal: its.seal, why: '先等我看看' })
  assert.equal(/先等我看看/.test(JSON.stringify(await drafts.far('h-far'))), false)
  assert.match((await drafts.newsFor(FAR)).find(({ id }) => id === its.id)!.text, /先等我看看/)
})

test('where it cannot be noted how far it is, it stops there, and says what is on the defect and what is not', async () => {
  const from = storageLikeOrcas()
  const full: Written = () => { from.state.isFull = true; return { ok: true, value: {} } }
  const { drafts, only, put, namesSent } = begin(from, [full])
  await put('defect.attach', { files: ['a.log', 'b.log'].map(fileOf) })
  const shown = await only()
  await drafts.send(shown.id, { seal: shown.seal, text: '' })
  const stopped = await only()
  assert.equal(stopped.state, 'failed')
  assert.match(stopped.why!, /a\.log 已经在单子上了；b\.log 没有传/)
  // Orca is closed before anything more could be written down: what is asked about then is the last that was.
  from.state.isFull = false
  const after = begin(from)
  const unsure = await after.only()
  assert.deepEqual(unsure.facts.map(({ name, value }) => `${name}：${value}`), ['不知道传上去没有：a.log', '还没有传：b.log'])
  await after.drafts.settle(unsure.id, { seal: unsure.seal, isSent: true })
  const waits = await after.only()
  await after.drafts.send(waits.id, { seal: waits.seal, text: '' })
  assert.deepEqual([namesSent(), after.namesSent()], [[['a.log']], [['b.log']]])
})

test('when a defect was made and nobody heard its number, its files go to the one that they say it is', async () => {
  const { drafts, only, put, written, namesSent } = begin(undefined, [UNSURE])
  await put('defect.new', { text: '步骤：点登录', params: { space: 'space', title: '登录报错', iteration: '', severity: '', fixer: null, filled: [] }, files: [fileOf('a.log')] })
  const shown = await only()
  await drafts.send(shown.id, { seal: shown.seal, text: '步骤：点登录' })
  const unsure = await only()
  assert.match(unsure.asks!, /单号/)
  await assert.rejects(drafts.settle(unsure.id, { seal: unsure.seal, isSent: true }), /单号/)
  await drafts.settle(unsure.id, { seal: unsure.seal, isSent: true, where: REF.number })
  const waits = await only()
  assert.deepEqual([waits.state, waits.title, waits.files.map(({ name }) => name)], ['waiting', '给 …0003 传 1 个附件', ['a.log']])
  await drafts.send(waits.id, { seal: waits.seal, text: '' })
  assert.deepEqual([namesSent().at(-1), written.at(-1)!.input.ref], [['a.log'], REF])
})

test('whoever this person speaks to in other words of theirs hears of it: it stands on the card before it can go out, and the one from before hears nothing', async () => {
  const { drafts, only, put, written } = begin()
  await put('defect.write', { text: '@小周 看一下' })
  const shown = await only()
  assert.deepEqual(shown.effects, ['飞书会通知 小周'])
  // Pressed at once, before anything of the words was kept.
  await assert.rejects(drafts.send(shown.id, { seal: shown.seal, text: '@小王 看一下', effects: shown.effects }), /飞书会通知 小王/)
  assert.equal(written.length, 0)
  const now = await only()
  assert.deepEqual([now.seal, now.typed, now.effects], [shown.seal, '@小王 看一下', ['飞书会通知 小王']])
  await drafts.send(now.id, { seal: now.seal, text: '@小王 看一下', effects: now.effects })
  assert.deepEqual(written.map(({ input }) => [input.text, input.mentions.map(({ name }: { name: string }) => name)]), [['@小王 看一下', ['小王']]])
})

test('what is typed is looked at by itself, and while that is not known the card does not name the one from before', async () => {
  const { drafts, only, put } = begin()
  await put('defect.write', { text: '@小周 看一下' })
  const { id, seal } = await only()
  await drafts.type(id, { seal, text: '@小周 看一下日志' })
  assert.deepEqual((await only()).effects, ['飞书会通知 小周'])
  await drafts.type(id, { seal, text: '@小王 看一下日志' })
  assert.deepEqual((await only()).effects, ['改过 @ 的人，正在核对飞书会通知谁'])
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual((await only()).effects, ['飞书会通知 小王'])
})

test('two Orcas on one computer keep the files of their drafts apart: each begins to count at one, and whoever leaves the team in one takes nothing from the other', async () => {
  const [one, other] = [begin(), begin()]
  await one.put('defect.attach', { files: [fileOf('a.log')] })
  await other.put('defect.attach', { files: [{ name: 'a.log', data: Buffer.from('something else').toString('base64') }] })
  const shown = await one.only()
  assert.equal(shown.id, (await other.only()).id)
  await other.drafts.clear()
  assert.equal((await one.drafts.send(shown.id, { seal: shown.seal, text: '' })).state, 'sent')
  assert.deepEqual(one.namesSent(), [['a.log']])
})
