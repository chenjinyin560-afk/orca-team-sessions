/**
 * Opening the panel while the team server takes its time, or does not answer at all, as behind a VPN that is off: what is on
 * this computer is there at once, and the team's list says what it waits for. Before, all of it stood at “正在打开……” for up to
 * a minute (2026-12-24).
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Opening, OwnList } from '../../protocol'
import { joined, open, opening, own, ownList, sample, testClock, type Answers, type Page } from './kit'
import { entriesIn, rightClick } from './pointing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

/** Opens it with a clock that goes on by so much, as nothing else would then. */
async function openedAfter(ms: number, answers: Answers, tab: 'mine' | 'team') {
  const clock = testClock()
  const opened = open({ answers: sample(answers), storage: { panel: { tab } }, clock })
  // In small steps: what is to be done later is only known once what comes before it is through.
  for (let gone = 0; gone < ms; gone += 50) await clock.tick(50)
  page = await opened
  return clock
}
const NEVER = new Promise<never>(() => {})

test('one’s own sessions on this computer are there while the server has not answered; which of them are shared is known once it has', async () => {
  const mine = own({ title: '本机的会话' })
  const asked: unknown[] = []
  let answer!: (list: OwnList) => void
  const later = new Promise<OwnList>((resolve) => { answer = resolve })
  await openedAfter(1_000, {
    'panel.open': NEVER, 'computers.list': NEVER, 'computers.here': { place: 'local', hostId: 'h1', name: '笔记本（这台）', online: false, reads: true },
    'computers.allSessions': (how: { soon?: boolean }) => {
      asked.push(how)
      return how.soon ? ownList([mine], { isAlone: true }) : later
    }
  }, 'mine')
  assert.ok(page.shows('本机的会话'), page.text())
  assert.deepEqual(asked, [{ hostId: 'h1', soon: true }, { hostId: 'h1' }], 'and it is read again with the time that the server needs')
  answer(ownList([own({ title: '本机的会话', sharedId: 's9', visibility: 'team', role: 'view' })]))
  await page.tick(0)
  await rightClick(page, '.left [data-key]')
  assert.ok(entriesIn(page).includes('共享设置…'), String(entriesIn(page)))
})

test('the team’s list says that the server is asked, after ten seconds that it does not answer; it is asked again then, and the first answer counts', async () => {
  const answers: ((value: Opening) => void)[] = []
  await openedAfter(1_000, { 'panel.open': () => new Promise<Opening>((resolve) => answers.push(resolve)) }, 'team')
  assert.ok(page.shows('正在读取团队的会话……') && page.find('我的') && page.find('设置'), page.text())
  await page.tick(8_900)
  assert.deepEqual([page.shows('没有答'), answers.length], [false, 1])
  await page.tick(200)
  assert.ok(page.shows('团队服务器没有答，正在重试'), page.text())
  assert.equal(answers.length, 2)
  answers[1](opening())
  await page.tick(0)
  assert.ok(page.shows('修登录') && !page.shows('没有答'), page.text())
  answers[0](opening(joined, null))
  await page.tick(60_000)
  assert.ok(page.shows('修登录'), 'what comes after that changes nothing')
  assert.equal(answers.length, 2, 'and nobody asks again')
})

test('a server that answers in time is asked for each thing once, and the panel opens as it always did', async () => {
  page = await open({ answers: sample(), storage: { panel: { tab: 'mine' } } })
  assert.deepEqual([page.count('team.status'), page.count('computers.here'), page.count('panel.open'), page.count('computers.list'), page.count('computers.allSessions')], [0, 0, 1, 1, 1])
})
