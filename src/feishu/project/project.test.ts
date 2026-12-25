/**
 * What this person sees first: a space with iterations that run, all of its defects and how many of them are theirs, and what was read before while Feishu is not there.
 * Of the first list of what to test for 飞书项目: 第一次打开迭代, 超过 50 张和超过 600 张, 断网时旧列表还在, 没装命令, and the pictures.
 */
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { FIXER, SPACE, SPRINT, WANG } from '../../../test/fake-meegle.mjs'
import { getTool } from './get-tool'
import type { FeishuProject } from './project'
import { pieceOf } from './read'
import { failsAs, feishuHere, type Here } from './testing'
import { ownTools } from './tool'

const IN = { space: SPACE.key, iteration: SPRINT }
let here: Here
let project: FeishuProject
beforeEach(() => {
  here = feishuHere()
  project = here.begin()
})
afterEach(() => here.end())

test('nobody has to choose a space first: it is the one that they were in last, of those with an iteration that runs; what they choose is kept', async () => {
  here.feishu.change(({ spaces }: any) => spaces.unshift({ ...SPACE, key: 'n'.repeat(24), name: '只有需求的', simple: 'plain', fields: [] }, { ...SPACE, key: 'e'.repeat(24), name: '还没有迭代的', simple: 'empty' }))
  const { chosen, others } = await project.spaces()
  assert.deepEqual([chosen.map(({ name }) => name), others.map(({ name }) => name)], [['演示空间'], ['只有需求的', '还没有迭代的']])
  await assert.rejects(project.findSpace('只有需求的'), failsAs('refused'))
  await assert.rejects(project.findSpace('没有这个'), failsAs('refused', /没找到这个空间/))
  await project.chooseSpaces([...chosen, await project.findSpace('https://project.feishu.cn/empty/sprint/homepage')])
  assert.deepEqual((await here.begin().spaces()).chosen.map(({ simple }) => simple), ['demo', 'empty'])
})

test('a space that this person may not look into any more does not take the others with it; it is said which, and why (Review 23)', async () => {
  here.feishu.put()
  const other = { ...SPACE, key: 'o'.repeat(24), name: '另一个空间', simple: 'other', members: null }
  here.feishu.change(({ spaces }: any) => spaces.push(other))
  const { chosen } = await project.spaces()
  await project.chooseSpaces([...chosen, await project.findSpace('另一个空间')])
  assert.deepEqual((await project.iterations()).failed, [])
  here.feishu.change(({ spaces }: any) => { spaces.find(({ simple }: any) => simple === 'other').members = [WANG] })
  const { iterations, failed } = await project.iterations(true)
  assert.ok(iterations.length > 0 && iterations.every(({ space }) => space === SPACE.key))
  assert.deepEqual(failed!.map(({ space, why }) => [space.name, why.length > 0]), [['另一个空间', true]])
  here.meegle.mood('offline')
  await assert.rejects(project.iterations(true), failsAs('no_feishu')) // that is so for all of them
})

test('an iteration says how many of its defects are open, and how many wait for this person', async () => {
  here.feishu.put()
  here.feishu.put()
  here.feishu.put({ roles: { [FIXER]: [WANG] } })
  here.feishu.put({ state: '已修复' })
  here.feishu.put({ state: '已关闭' })
  const { iterations } = await project.iterations()
  const { open, mine, isDone } = iterations.find(({ id }) => id === SPRINT)!
  assert.deepEqual({ open, mine, isDone }, { open: 4, mine: 2, isDone: false })
  assert.equal((await project.defects(IN)).defects.length, 5)
})

/** Many at once: each by itself would take a while. */
function fill(count: number): void {
  const like = here.feishu.defect(here.feishu.put())
  here.feishu.change(({ defects }: any) => {
    for (let at = 2; at <= count; at++) defects.push({ ...like, number: `10000${String(at).padStart(5, '0')}`, title: `缺陷 ${at}`, updatedAt: like.updatedAt - at * 1_000 })
  })
}

test('more than one page: each defect is there once; of more than six hundred the last changed are, and it says that there are more', async () => {
  fill(130)
  const { defects, more } = await project.defects(IN)
  assert.deepEqual([new Set(defects.map(({ number }) => number)).size, defects.length, more], [130, 130, false])
  here.feishu.change((all: any) => { all.defects = [] })
  fill(610)
  const many = await project.defects(IN, true)
  assert.deepEqual([new Set(many.defects.map(({ number }) => number)).size, many.more], [600, true])
  assert.ok(many.defects.some(({ title }) => title === '缺陷 2') && !many.defects.some(({ title }) => title === '缺陷 610'))
})

test('going back and forth asks Feishu nothing; when it is not there, what was read before is still given, and why nothing new came', async () => {
  here.feishu.put()
  await project.iterations()
  await project.defects(IN)
  const asked = here.feishu.calls().length
  await Promise.all([project.iterations(), project.defects(IN), project.iterations()])
  assert.equal(here.feishu.calls().length, asked)
  here.meegle.mood('offline')
  await assert.rejects(project.iterations(true), failsAs('no_feishu'))
  assert.equal((await project.iterations()).iterations.length, 2)
  await assert.rejects(project.defect(here.ref('1000000001')), failsAs('no_feishu'))
  here.meegle.mood('odd')
  await assert.rejects(project.defect(here.ref('1000000001')), failsAs('odd_answer'))
})

test('a picture of a defect comes to the panel in pieces that make the whole of it, and only what Feishu has can be asked for', async () => {
  const number = here.feishu.put()
  const [file, bytes] = [path.join(here.folder, 'large.png'), Buffer.alloc(1_200_000, 'a picture')]
  writeFileSync(file, bytes)
  await project.attach(here.ref(number), [{ path: file, name: 'large.png' }], '')
  const { comments: [{ text }] } = await project.comments(here.ref(number))
  const address = /\((https:[^)]+)\)/.exec(text)![1]
  let data = ''
  let count = 0
  for (let from: number | null = 0; from !== null; count++) {
    const piece: Awaited<ReturnType<typeof pieceOf>> = await pieceOf(here.ref(number), address, from)
    assert.ok(piece.data.length < 1_000_000, 'Orca takes no more at once')
    data += piece.data
    from = piece.next
  }
  assert.ok(count > 1 && Buffer.from(data, 'base64').equals(bytes))
  await assert.rejects(pieceOf(here.ref(number), 'file:///etc/passwd', 0), failsAs('refused'))
})

// ----- the tool itself -----

test('the tool that is fetched is used only when it is the very one that its makers published; else it says from where it was not', async () => {
  const before = globalThis.fetch
  const asked: string[] = []
  const answers: (() => Response)[] = [() => new Response('something else'), () => new Response('no', { status: 503 })]
  globalThis.fetch = (async (address: string) => {
    asked.push(new URL(address).host)
    return answers.shift()?.() ?? (() => { throw new TypeError('fetch failed') })()
  }) as typeof fetch
  try {
    await assert.rejects(getTool(), (error: unknown) => /registry\.npmjs\.org 下载的不是官方发布的那一份，没有用它；registry\.npmmirror\.com 返回 503/.test((error as Error).message))
    await assert.rejects(getTool(), (error: unknown) => /连不上 registry\.npmjs\.org；连不上 registry\.npmmirror\.com/.test((error as Error).message))
  } finally {
    globalThis.fetch = before
  }
  assert.deepEqual(asked, ['registry.npmjs.org', 'registry.npmmirror.com', 'registry.npmjs.org', 'registry.npmmirror.com'])
  assert.ok(!existsSync(ownTools()), 'nothing of it is on this computer')
})

test('nobody has the tool: that is said before anything else, and a login is not asked for', async () => {
  const kept = process.env.PATH
  process.env.PATH = path.join(here.folder, 'nothing')
  try {
    assert.equal((await here.begin().signIn.account()).is, 'none')
    await assert.rejects(here.begin().iterations(), failsAs('no_tool'))
  } finally {
    process.env.PATH = kept
  }
})
