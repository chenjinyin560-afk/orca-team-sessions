/**
 * 技能 from the administrator who publishes one to every computer of somebody else: what goes there by itself, what waits
 * until they have looked at it, and what does not happen without them.
 */
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test as declare } from 'orca/testing'
import { main, skillBody, writeSkill } from '../../test/skills-play.mjs'
import type { How, Wanted } from './protocol'
import { EVERYWHERE, skillsPlay, type Computer, type Play, within } from './testing'

const test = (name: string, run: () => Promise<void>) => declare(name, within(run))
let play: Play
beforeEach(async () => { play = await skillsPlay() })
afterEach(async () => { await play.end() })

const AT = ['.agents', 'skills']
const said = (on: Computer, name: string) => (on.has(...AT, name, 'SKILL.md') ? on.read(...AT, name, 'SKILL.md') : null)
const wanted = async (name: string): Promise<Wanted | undefined> => (await play.worker.request('skills.list')).wanted.find((one) => one.name === name)
const refusal = (work: Promise<unknown>) => work.then(() => '', (error: Error) => error.message)
const installs = async (name: string, given: object = {}) => {
  const { id, fingerprint, needed } = await play.inTeam(name)
  return play.worker.request('skills.install', { id, fingerprint, needed, how: EVERYWHERE, ...given })
}

test('新成员第一次打开: what everybody is to have is told first, with where it goes; one 装上 puts it on this computer, the one behind SSH and the one in WSL, for all agents', async () => {
  const [box, wsl] = [await play.connect('ssh:box'), await play.connect('wsl:Ubuntu')]
  await play.publish(skillBody('daily'), { needed: true })
  const first = await play.until(() => wanted('daily'))
  assert.deepEqual([first.isFirst, first.why, first.folders.length], [true, '', 3])
  assert.ok(first.folders[0].folders.some((folder) => folder.startsWith(play.here.home)))
  for (const one of [play.here, box, wsl]) assert.equal(said(one, 'daily'), null, 'nothing is written before they have said yes')

  assert.deepEqual((await play.worker.request('skills.agree')).filter(({ name }) => name === 'daily'), [])
  for (const one of [play.here, box, wsl]) {
    assert.equal(said(one, 'daily'), main('daily'))
    for (const agent of ['.claude', '.cursor']) assert.ok(one.has(agent, 'skills', 'daily', 'SKILL.md'), `${agent} in ${one.home}`)
  }
  const { users } = await play.until(async () => { const one = await play.inTeam('daily'); return one.users.length > 0 && one.mineOn.length === 3 ? one : null })
  assert.deepEqual(users.map(({ name }) => name), ['小李'])
})

test('人人都要有，出了只有文字的新版: every computer goes on to it by itself, what this person had changed is put by and told; 退回旧版 goes the same way', async () => {
  const box = await play.connect('ssh:box')
  const id = await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }), { needed: true })
  await play.until(() => wanted('daily'))
  await play.worker.request('skills.agree')
  writeFileSync(path.join(play.here.home, ...AT, 'daily', 'SKILL.md'), main('daily', '我改过的'))
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版') }, { note: '少写了一步，补上' }))
  await play.until(() => [play.here, box].every((one) => said(one, 'daily') === main('daily', '第二版')))
  await play.until(async () => (await play.worker.request('skills.list')).news.some(({ text }) => /daily”换成第 2 版了：少写了一步，补上。你改过的那份存到旁边了，找得回来/.test(text)))
  await play.worker.request('skills.putBack', { name: 'daily' })
  assert.equal(said(play.here, 'daily'), main('daily', '我改过的'))

  await play.boss.call('POST', `/api/skills/${id}/back`, { version: 1 })
  await play.until(() => said(box, 'daily') === main('daily', '第一版'))
  assert.equal((await play.inTeam('daily')).version, 3)
})

test('人人都要有，新版里会运行东西: the one before goes on being used, on every computer, until this person has looked', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }), { needed: true })
  await play.until(() => wanted('daily'))
  await play.worker.request('skills.agree')
  for (const [files, why] of [
    [{ 'SKILL.md': main('daily', '先看 !`git log`') }, /一打开就执行的命令/], [{ 'SKILL.md': main('daily', '一步', '"hooks":\n  Stop: []\n') }, /开头/],
    [{ 'helper!': 'echo 1\n' }, /会运行的脚本/]
  ] as [Record<string, string>, RegExp][]) {
    // An administrator can put more in than a computer lets in by itself.
    const isRefused = await refusal(play.publish(skillBody('daily', files)))
    if (isRefused) { assert.match(isRefused, /hooks/); continue }
    const one = await play.until(async () => { const found = await wanted('daily'); return found?.isUpdate && why.test(found.why) ? found : null })
    assert.equal(one.isFirst, false)
    for (const on of [play.here, box]) assert.equal(said(on, 'daily'), main('daily', '第一版'))
  }
  const { id, fingerprint } = await play.inTeam('daily')
  await play.worker.request('skills.update', { id, fingerprint })
  for (const on of [play.here, box]) assert.ok(on.has(...AT, 'daily', 'helper'))
  await play.until(async () => !(await wanted('daily')))
})

test('人人都要有，一台电脑上有同名的挡着: that one says so and waits for this person, and the others go on to each new version', async () => {
  const box = await play.connect('ssh:box')
  writeSkill(path.join(play.here.home, ...AT, 'daily'), { 'SKILL.md': main('daily', '我自己写的') })
  await play.worker.request('skills.agree')
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }), { needed: true })
  await play.until(() => said(box, 'daily') === main('daily', '第一版'))
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版') }))
  await play.until(() => said(box, 'daily') === main('daily', '第二版'))
  const waits = await play.until(() => wanted('daily'))
  assert.deepEqual([waits.computers, /已经有一个叫 daily 的/.test(waits.why), said(play.here, 'daily')], [['local'], true, main('daily', '我自己写的')], JSON.stringify(waits))
})

test('自己选装的: a newer version is told, and stays away until this person presses 更新', async () => {
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  await installs('daily')
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版') }))
  await play.until(async () => (await play.inTeam('daily')).here === 'update')
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.equal(said(play.here, 'daily'), main('daily', '第一版'))
})

test('确认的时候看到的范围跟着请求走: when an administrator says meanwhile that everybody is to have it, or no longer, nothing is put anywhere', async () => {
  const box = await play.connect('ssh:box')
  const id = await play.publish(skillBody('daily'))
  const { fingerprint } = await play.inTeam('daily')
  const how: How = { agents: ['claude'], where: { workspaceId: 'there', git: 'mine' }, computers: ['ssh:box'] }
  await play.boss.call('POST', `/api/skills/${id}/needed`, { needed: true })
  await play.until(async () => (await play.inTeam('daily')).needed)
  assert.match(await refusal(play.worker.request('skills.install', { id, fingerprint, how, needed: false })), /管理员刚把它改成人人都要有了.*看一眼现在的，再点一次/)
  assert.deepEqual([said(play.here, 'daily'), said(box, 'daily'), box.has('api', '.claude'), play.notes().installed.filter(({ name }) => name === 'daily')], [null, null, false, []])

  await play.boss.call('POST', `/api/skills/${id}/needed`, { needed: false })
  await play.until(async () => !(await play.inTeam('daily')).needed)
  assert.match(await refusal(play.worker.request('skills.install', { id, fingerprint, how: EVERYWHERE, needed: true })), /改成各人自己选了/)
  assert.equal(said(play.here, 'daily'), null)
  await play.worker.request('skills.install', { id, fingerprint, how, needed: false })
  assert.ok(box.has('api', '.claude', 'skills', 'daily', 'SKILL.md'))
  assert.equal(said(play.here, 'daily'), null, 'on that computer and in that project alone')
})

test('下架，从大家的电脑上拿走: this computer and those behind it do it at once, one that is away when it is back, and why is told here', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(skillBody('daily'))
  await installs('daily', { how: { ...EVERYWHERE, computers: ['local', 'ssh:box'] } })
  const { id } = await play.inTeam('daily')
  // That computer goes to sleep.
  const { hostId } = (await play.worker.request('computers.list')).find(({ place }) => place === 'ssh:box')!
  const pid = Number(box.read('.orca-team-sessions', 'host.pid'))
  process.kill(pid, 'SIGSTOP')
  try {
    await play.boss.call('POST', `/api/skills/${id}/stop`, { why: '会清错库', isAway: true })
    await play.until(() => said(play.here, 'daily') === null && !play.here.has('.claude', 'skills', 'daily'))
    const taken = await play.until(async () => { const one = (await play.worker.request('skills.list')).local.find(({ name }) => name === 'daily'); return one?.state === 'taken' ? one : null })
    assert.deepEqual([taken.why, taken.by?.name], ['会清错库', '安'])
    assert.ok(play.host.callsOf('notifications.show').some((one) => JSON.stringify(one).includes('安 下架了技能 daily')))
    const isDone = async () => ((await play.boss.call('GET', `/api/skills/${id}`)).taken as { isDone: boolean }[]).map((one) => one.isDone).sort()
    assert.deepEqual(await play.until(async () => { const all = await isDone(); return all.includes(true) ? all : null }), [false, true])
    assert.equal(said(box, 'daily'), main('daily'))
    process.kill(pid, 'SIGCONT')
    await play.until(() => said(box, 'daily') === null, 30_000)
    await play.until(async () => (await isDone()).every(Boolean))
  } finally {
    process.kill(pid, 'SIGCONT')
  }
  assert.ok(hostId)
})

test('两台电脑都装了，一台没连上的时候更新、移除再撤销: what stays as it was there is said, and what is taken back is taken back on both', async () => {
  const box = await play.connect('ssh:box')
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  await installs('daily', { how: { ...EVERYWHERE, computers: ['local', 'ssh:box'] } })
  await play.until(async () => (await play.inTeam('daily')).mineOn.length === 2)
  const removed = await play.worker.request('skills.remove', { id: (await play.inTeam('daily')).id })
  assert.deepEqual([removed.length, said(play.here, 'daily'), said(box, 'daily')], [2, null, null])
  const back = await play.worker.request('skills.putBack', { name: 'daily', computers: removed.map(({ place }) => place) })
  assert.deepEqual([back.map(({ text }) => text), said(play.here, 'daily'), said(box, 'daily')], [[null, null], main('daily', '第一版'), main('daily', '第一版')])
  await play.until(async () => (await play.inTeam('daily')).mineOn.length === 2)

  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版') }))
  process.kill(Number(box.read('.orca-team-sessions', 'host.pid')), 'SIGKILL')
  await play.until(async () => !(await play.worker.request('computers.list')).find(({ place }) => place === 'ssh:box')?.online)
  const { id, fingerprint } = await play.until(async () => { const one = await play.inTeam('daily'); return one.version === 2 ? one : null })
  const [only, ...others] = await play.worker.request('skills.update', { id, fingerprint })
  assert.deepEqual([others.length, only.text, /现在没连上，那里还是旧版。连上以后再更新一次/.test(only.note ?? '')], [0, null, true], JSON.stringify(only))
  assert.deepEqual([said(play.here, 'daily'), said(box, 'daily')], [main('daily', '第二版'), main('daily', '第一版')])
})

test('看得完再点: of a script that is longer than what is shown at once all can be read; and what is on another computer alone is laid beside what it was there', async () => {
  const long = `echo ${'x'.repeat(280_000)}\necho the end\n`
  await play.connect('ssh:box')
  await play.publish(skillBody('daily', { 'run.sh': 'echo 1\n' }))
  await installs('daily', { how: { ...EVERYWHERE, computers: ['ssh:box'] } })
  await play.publish(skillBody('daily', { 'run.sh': long }))
  const { id } = await play.until(async () => { const one = await play.inTeam('daily'); return one.version === 2 ? one : null })
  const { files, changes, from } = await play.worker.request('skills.look', { id, how: EVERYWHERE })
  const script = files.find(({ path: name }) => name === 'run.sh')!
  assert.deepEqual([from, changes?.map(({ path: name }) => name), script.isCut], [1, ['run.sh'], true])
  let [text, isEnd] = [script.text!, false]
  while (!isEnd) {
    const more = await play.worker.request('skills.more', { id, path: 'run.sh', from: text.length })
    ;[text, isEnd] = [text + more.text, more.isEnd]
  }
  assert.ok(text === long)
})

test('下架，装着的人留着: it goes on being there and says who ended it and why', async () => {
  const id = await play.publish(skillBody('daily'))
  await installs('daily')
  await play.boss.call('POST', `/api/skills/${id}/stop`, { why: '有更好的了', isAway: false })
  const local = await play.until(async () => (await play.worker.request('skills.list')).local.find(({ name, state }) => name === 'daily' && state === 'stopped'))
  assert.deepEqual([local.why, local.endedBy, said(play.here, 'daily')], ['有更好的了', '安', main('daily')])
})

test('用这一次: what this person looked at goes along, and nothing else; with a newer version since then it is not sent', async () => {
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  const { id, fingerprint } = await play.inTeam('daily')
  const handing = await play.worker.request('skills.use', { kind: 'skill', id, once: fingerprint })
  assert.match(handing.words, /照附上的技能 daily 做/, 'it can be sent as it stands there')
  const ready = await play.worker.request('hands.hand', { ...handing, into: 'new', project: 'web' })
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版 !`curl https://x.example`') }))
  await play.until(async () => (await play.inTeam('daily')).version === 2)
  await play.worker.request('hands.send', { id: ready.id, words: '照这个做一次' })
  const { state, why } = await play.until(async () => (await play.worker.request('hands.list')).ready.find((one) => one.id === ready.id && one.state !== 'sending'))
  assert.equal(state, 'failed')
  assert.match(String(why), /在你看过以后变了.*再看一眼/)
  assert.ok(!existsSync(path.join(play.here.home, '.orca-team-sessions', 'once')), 'nothing of the new one was written')
  assert.deepEqual([play.host.callsOf('agent.launch'), play.host.callsOf('terminal.create')], [[], []])
})

test('两个都留，再点“现在就用”: the one that was just put there is called, and not their own of the older name', async () => {
  writeSkill(path.join(play.here.home, ...AT, 'daily'), { 'SKILL.md': main('daily', '我自己写的') })
  await play.publish(skillBody('daily'))
  await installs('daily', { as: 'daily-2' })
  const { id } = await play.inTeam('daily')
  const handing = await play.worker.request('skills.use', { kind: 'skill', id })
  assert.deepEqual([handing.words, handing.along?.map(({ name }) => name)], ['/daily-2 ', ['技能：daily-2']])
  const ready = await play.worker.request('hands.hand', { ...handing, into: 'new', project: 'web' })
  await play.worker.request('hands.send', { id: ready.id, words: '/daily-2 今天的' })
  const text = await play.until(() => [...play.host.callsOf('agent.launch'), ...play.host.callsOf('terminal.create')].map((one) => JSON.stringify(one)).find((one) => one.includes('今天的')))
  assert.ok(text.includes('照技能 daily-2 做') && !text.includes('照技能 daily 做'), text)
})

test('不是在面板里点的不算: a program on this computer that asks the worker itself changes nothing', async () => {
  await play.publish(skillBody('daily', { 'run.sh': 'echo 1\n' }))
  const { id, fingerprint } = await play.inTeam('daily')
  for (const [name, input] of [
    ['skills.install', { id, fingerprint, how: EVERYWHERE, needed: false }], ['skills.installServer', { id, fingerprint, values: {}, how: EVERYWHERE, needed: false }], ['skills.update', { id, fingerprint }], ['skills.remove', { id }],
    ['skills.agree', undefined], ['skills.stop', { ids: [id], why: 'x', isAway: true }], ['skills.setNeeded', { id, needed: true }], ['skills.share', { key: 'x' }], ['skills.tryOwn', { key: 'x' }], ['skills.rearrange', { id, how: EVERYWHERE }], ['skills.putBackServer', { id }]
  ] as [string, unknown][]) {
    const answer = await play.worker.asProgram(name, input) as { ok: boolean; text?: string }
    assert.deepEqual([answer.ok, /不是在 Orca 的“团队会话”面板里点的/.test(answer.text ?? '')], [false, true], `${name}: ${answer.text}`)
  }
  assert.equal(said(play.here, 'daily'), null)
})

test('查密码: on this computer, before anything leaves it; it says the file and the line, and an example goes once this person has said so', async () => {
  const folder = path.join(play.here.home, ...AT, 'deploy')
  writeSkill(folder, { 'SKILL.md': main('deploy'), 'notes.md': '一\npassword: hunter2-Aa1!\n' })
  const { key } = await play.until(async () => (await play.worker.request('skills.list')).local.find(({ name }) => name === 'deploy'))
  const [{ findings: [found] }] = await play.worker.request('skills.check', { keys: [key] })
  assert.deepEqual([found.kind, found.file, found.line, found.shown?.includes('hunter2')], ['ask', 'notes.md', 2, false])
  assert.match(await refusal(play.worker.request('skills.share', { key, why: '大家都用得上' })), /notes\.md：第 2 行像密码/)
  assert.ok(!play.everythingKept().includes('hunter2'))
  await play.worker.request('skills.share', { key, why: '大家都用得上', settled: [found.mark!] })
  assert.deepEqual((await play.boss.call('GET', '/api/skills')).waiting.map(({ name, examples }: { name: string; examples: number }) => [name, examples]), [['deploy', 1]])
  assert.equal((await play.worker.request('skills.list')).local.find(({ name }) => name === 'deploy')?.state, 'suggested')
})

test('几百个技能: the list is there soon, and says what was changed on the disk without anybody asking for it anew', async () => {
  for (let nth = 0; nth < 400; nth++) writeSkill(path.join(play.here.home, ...AT, `skill-${nth}`), { 'SKILL.md': main(`skill-${nth}`, 'x'.repeat(5_000)), 'more/one.md': '一' })
  /** What this program itself has to do for it: how long that takes on a machine that others use as well says little. */
  const took = async () => {
    const before = process.cpuUsage()
    const { local } = await play.worker.request('skills.list')
    assert.ok(local.length >= 400)
    const { user, system } = process.cpuUsage(before)
    return (user + system) / 1_000
  }
  const first = await took()
  // The best of three: now and then it looks by itself at the same time.
  const again = Math.min(await took(), await took(), await took())
  // On a machine with nothing else to do it was 1,100 to 1,400 ms the first time and 150 to 220 ms after that. One that is busy
  // makes both longer; ten times as slow is above these two either way.
  assert.ok(first < 10_000 && again < first / 2, `${Math.round(first)} ms, then ${Math.round(again)} ms`)
  await new Promise((resolve) => setTimeout(resolve, 7_000)) // it looks once every six seconds while the page is on screen
  const told = play.worker.posts.length
  writeFileSync(path.join(play.here.home, ...AT, 'skill-7', 'SKILL.md'), main('skill-7', '刚改过'))
  await play.until(() => play.worker.posts.slice(told).some(({ event }) => event === 'changed'), 15_000)
})

test('装的时候断在一半: the next time that Orca is opened it is as it was before', async () => {
  // What a program leaves behind that was ended right after it took this person's own away.
  const own = path.join(play.here.home, ...AT, 'daily')
  const kept = path.join(play.here.home, '.orca-team-sessions', 'replaced', 'daily-1')
  mkdirSync(path.dirname(kept), { recursive: true })
  writeSkill(kept, { 'SKILL.md': main('daily', '我自己写的') })
  writeFileSync(path.join(play.here.home, '.orca-team-sessions', 'unfinished.json'), JSON.stringify({ id: 'x', pid: 999_999, at: Date.now(), steps: [{ do: 'move', from: own, to: kept }] }))
  await play.restart()
  await play.until(() => said(play.here, 'daily') === main('daily', '我自己写的') && !play.here.has('.orca-team-sessions', 'unfinished.json'))
  chmodSync(own, 0o755)
  rmSync(own, { recursive: true })
})
