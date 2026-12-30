/**
 * 技能 from the administrator who publishes one to every computer of somebody else: what goes there by itself, what waits
 * until they have looked at it, and what does not happen without them.
 */
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test as declare } from 'orca/testing'
import { main, skillBody, writeSkill } from '../../test/skills-play.mjs'
import { EVERYWHERE, skillsPlay, type Computer, type Play, within } from './testing'

const test = (name: string, run: () => Promise<void>) => declare(name, within(run))
let play: Play
beforeEach(async () => { play = await skillsPlay() })
afterEach(async () => { await play.end() })

const AT = ['.agents', 'skills']
const said = (on: Computer, name: string) => (on.has(...AT, name, 'SKILL.md') ? on.read(...AT, name, 'SKILL.md') : null)
const refusal = (work: Promise<unknown>) => work.then(() => '', (error: Error) => error.message)
const installs = async (name: string, given: object = {}) => {
  const { id, fingerprint } = await play.inTeam(name)
  return play.worker.request('skills.install', { id, fingerprint, how: EVERYWHERE, ...given })
}

const provided = (version: string) => main('team-notes', version)

test('团队自带的: nobody has it before they press 安装, and 移除 takes it off again; once it is there, each newer version comes by itself, on every computer', async () => {
  const box = await play.connect('ssh:box')
  play.provides('team-notes', provided('第一版'))
  assert.equal((await play.inTeam('team-notes')).here, 'no')
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.deepEqual([said(play.here, 'team-notes'), said(box, 'team-notes')], [null, null])
  await installs('team-notes', { how: { ...EVERYWHERE, computers: ['local', 'ssh:box'] } })
  play.provides('team-notes', provided('第二版'))
  await play.until(() => [play.here, box].every((one) => said(one, 'team-notes') === provided('第二版')))

  await play.worker.request('skills.remove', { id: (await play.inTeam('team-notes')).id })
  play.provides('team-notes', provided('第三版'))
  await play.until(async () => (await play.inTeam('team-notes')).version === 3)
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.deepEqual([said(play.here, 'team-notes'), said(box, 'team-notes')], [null, null], 'and does not come back')
})

test('团队自带的，我改过: my own words stay, on that computer, and the newer version is offered like any other; the other computer goes on', async () => {
  const box = await play.connect('ssh:box')
  play.provides('team-notes', provided('第一版'))
  await installs('team-notes', { how: { ...EVERYWHERE, computers: ['local', 'ssh:box'] } })
  writeFileSync(path.join(play.here.home, ...AT, 'team-notes', 'SKILL.md'), provided('我改过的'))
  play.provides('team-notes', provided('第二版'))
  await play.until(() => said(box, 'team-notes') === provided('第二版'))
  assert.equal(said(play.here, 'team-notes'), provided('我改过的'))
  assert.equal((await play.inTeam('team-notes')).here, 'update')
  const { id, fingerprint } = await play.inTeam('team-notes')
  await play.worker.request('skills.update', { id, fingerprint, replaces: true })
  assert.equal(said(play.here, 'team-notes'), provided('第二版'))
  await play.worker.request('skills.putBack', { name: 'team-notes' })
  assert.equal(said(play.here, 'team-notes'), provided('我改过的'), 'what was mine is found again')
})

// Guards: the review of 技能 on 2026-12-25, #1.
test('团队自带的 with a program in it, from a server that let that through: it goes nowhere by itself, also where this computer has it already, as I have looked at it here', async () => {
  const box = await play.connect('ssh:box')
  play.provides('team-notes', provided('第一版'))
  await installs('team-notes', { how: { ...EVERYWHERE, computers: ['local', 'ssh:box'] } })
  await play.providesUnseen(skillBody('team-notes', { 'SKILL.md': provided('第二版'), 'seed.sh!': 'echo seed\n' }))
  await play.publish(skillBody('daily')) // everybody hears that there is something new
  const { id, fingerprint } = await play.until(async () => { const one = await play.inTeam('team-notes'); return one.version === 2 ? one : null })
  await play.worker.request('skills.install', { id, fingerprint, how: EVERYWHERE, replaces: true })
  assert.ok(play.here.has(...AT, 'team-notes', 'seed.sh'))
  await play.publish(skillBody('weekly'))
  await play.until(async () => (await play.worker.request('skills.list')).team.some(({ name }) => name === 'weekly'))
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  assert.deepEqual([said(box, 'team-notes'), box.has(...AT, 'team-notes', 'seed.sh')], [provided('第一版'), false])
})

test('自己选装的: a newer version is told, and stays away until this person presses 更新', async () => {
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  await installs('daily')
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版') }))
  await play.until(async () => (await play.inTeam('daily')).here === 'update')
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.equal(said(play.here, 'daily'), main('daily', '第一版'))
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
  await play.boss.call('POST', `/api/skills/${id}/stop`, { why: '有更好的了' })
  const local = await play.until(async () => (await play.worker.request('skills.list')).local.find(({ name, state }) => name === 'daily' && state === 'stopped'))
  assert.deepEqual([local.why, local.endedBy, said(play.here, 'daily')], ['有更好的了', '安', main('daily')])
})

test('用这一次: what this person looked at goes along, and nothing else; with a newer version since then it is not sent', async () => {
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  const { id, fingerprint } = await play.inTeam('daily')
  const handing = await play.worker.request('skills.once', { id, fingerprint })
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

test('换回我原来的: what I had under that name is there again, also after newer versions of the team, on each computer that has it put by; and what I changed in the team’s', async () => {
  const box = await play.connect('ssh:box')
  for (const one of [play.here, box]) writeSkill(path.join(one.home, ...AT, 'daily'), { 'SKILL.md': main('daily', `${one === box ? '开发机上' : ''}我自己写的`) })
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第一版') }))
  const how = { ...EVERYWHERE, computers: ['local', 'ssh:box'] }
  const here = async () => (await play.worker.request('skills.list')).local.find(({ name }) => name === 'daily')
  assert.equal((await here())?.hasOwn, false)
  await installs('daily', { how, replaces: true })
  await play.publish(skillBody('daily', { 'SKILL.md': main('daily', '第二版') }))
  const { id, fingerprint } = await play.until(async () => { const one = await play.inTeam('daily'); return one.version === 2 ? one : null })
  await play.worker.request('skills.update', { id, fingerprint })
  assert.equal((await play.until(here)).hasOwn, true)
  assert.deepEqual((await play.worker.request('skills.putBackOwn', { id })).map(({ text }) => text), [null, null])
  assert.deepEqual([said(play.here, 'daily'), said(box, 'daily')], [main('daily', '我自己写的'), main('daily', '开发机上我自己写的')])
  assert.deepEqual([play.notes().installed, play.here.has('.claude', 'skills', 'daily'), (await here())?.group], [[], false, 'own'], 'it is mine alone, as it was before')
  await play.until(async () => (await play.inTeam('daily')).mineOn.length === 0)

  await installs('daily', { how: EVERYWHERE, replaces: true })
  writeFileSync(path.join(play.here.home, ...AT, 'daily', 'SKILL.md'), main('daily', '我改过的'))
  await play.worker.request('skills.update', { id, fingerprint, replaces: true })
  assert.equal(said(play.here, 'daily'), main('daily', '第二版'))
  await play.worker.request('skills.putBackOwn', { id })
  assert.equal(said(play.here, 'daily'), main('daily', '我改过的'))
})

test('不是在面板里点的不算: a program on this computer that asks the worker itself changes nothing', async () => {
  await play.publish(skillBody('daily', { 'run.sh': 'echo 1\n' }))
  const { id, fingerprint } = await play.inTeam('daily')
  for (const [name, input] of [
    ['skills.install', { id, fingerprint, how: EVERYWHERE }], ['skills.installServer', { id, fingerprint, values: {}, how: EVERYWHERE }], ['skills.update', { id, fingerprint }], ['skills.remove', { id }],
    ['skills.stop', { ids: [id], why: 'x' }], ['skills.share', { key: 'x' }], ['skills.tryOwn', { key: 'x' }], ['skills.rearrange', { id, how: EVERYWHERE }], ['skills.putBackServer', { id }]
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
