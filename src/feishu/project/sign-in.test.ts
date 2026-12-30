/**
 * Signing in to Feishu Project: each time has a name of its own, and what was asked before is not for whoever comes next.
 * Against: Codex 2 and 3 of the last review of 飞书项目 (feishu-project-fix/codex.md), Codex 4 of the first one.
 */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { LI, ZHOU } from '../../../test/fake-meegle.mjs'
import type { Account } from './protocol'
import { SignIn } from './sign-in'
import { failsAs, feishuHere, type Here } from './testing'

let here: Here
beforeEach(() => { here = feishuHere() })
afterEach(() => here.end())

/** As when Orca is started. `ended`: the logins that were over; `heard`: who the bots were told of. */
function start() {
  const [ended, heard]: [string[], (string | null)[]] = [[], []]
  const signIn = new SignIn(here.given.orca, () => here.told.push('account'), ({ id }) => ended.push(id))
  const logins: string[] = []
  signIn.whenSignedIn((me) => { heard.push(me?.key ?? null); if (me) logins.push(me.login) })
  return { signIn, ended, heard, logins }
}
const inAs = (account: Account) => {
  assert.equal(account.is, 'in')
  return account as Extract<Account, { is: 'in' }>
}

test('a login goes on when Orca is started anew, while Feishu is not reached, and when it has run out; signing out ends it', async () => {
  const first = start()
  const { login, me } = inAs(await first.signIn.account())
  assert.deepEqual([me, first.signIn.loginId, first.logins], [{ key: LI, name: '小李' }, login, [login]])
  const { signIn, ended, heard } = start()
  assert.equal(inAs(await signIn.account()).login, login)
  here.meegle.mood('offline auth')
  assert.equal((await signIn.account(true)).is, 'unreachable')
  here.meegle.mood()
  here.meegle.signedInAs(LI, { isOver: true })
  assert.equal((await signIn.account(true)).is, 'over')
  assert.deepEqual([(await signIn.login())?.id, ended], [login, []])
  here.meegle.signedInAs(LI)
  assert.equal(inAs(await signIn.account(true)).login, login)
  assert.equal((await signIn.out()).is, 'out')
  assert.deepEqual([await signIn.login(), signIn.loginId, ended, heard], [null, null, [login], [LI, null]])
  here.meegle.signedInAs(LI)
  assert.notEqual(inAs(await signIn.account(true)).login, login)
})

test('somebody who signs out in a terminal has signed out here as well, also while Orca was closed', async () => {
  const { login } = inAs(await start().signIn.account())
  here.meegle.signedInAs(null)
  const { signIn, ended } = start()
  assert.equal((await signIn.account()).is, 'out')
  assert.deepEqual([await signIn.login(), ended], [null, [login]])
})

test('one signs in in two steps, by an address that can be opened anywhere, and it says when that ends', async () => {
  here.meegle.signedInAs(null)
  const { signIn } = start()
  assert.equal((await signIn.account()).is, 'out')
  const asked = await signIn.begin() as Extract<Account, { is: 'asked' }>
  assert.equal(asked.address, 'https://project.feishu.cn/device?code=ABCD-EFGH')
  assert.ok(asked.until > Date.now() + 500_000)
  assert.deepEqual(await signIn.account(), asked, 'that is how it is until they agree')
  here.meegle.agrees(LI)
  const account = inAs(await here.until(async () => { const now = await signIn.account(); return now.is === 'in' && now.since !== undefined && now }) as Account)
  assert.deepEqual([account.me.key, (await signIn.login())?.id], [LI, account.login])
})

test('when they do not agree, it says so, and can be begun again', async () => {
  here.meegle.signedInAs(null)
  const { signIn } = start()
  await signIn.begin()
  here.meegle.refuses()
  const { why } = await here.until(async () => { const now = await signIn.account(); return now.is === 'out' && now.why ? now as { why: string } : null })
  assert.match(why, /拒绝/)
  assert.equal((await signIn.begin()).is, 'asked')
  signIn.stop()
  assert.equal((await signIn.account()).is, 'out')
})

test('whoever wants to change to somebody else and does not is still signed in as before; once they have, the login before is over (found while the last review was dealt with)', async () => {
  const { signIn, ended, heard } = start()
  const { login } = inAs(await signIn.account())
  await signIn.begin()
  here.meegle.refuses()
  await here.until(async () => (await signIn.account()).is === 'in')
  assert.deepEqual([inAs(await signIn.account()).login, ended], [login, []])
  await signIn.begin()
  here.meegle.agrees(ZHOU)
  await here.until(async () => { const now = await signIn.account(); return now.is === 'in' && now.me.key === ZHOU })
  assert.notEqual(signIn.loginId, login)
  assert.deepEqual([ended, heard], [[login], [LI, ZHOU]])
})

test('what the tool said before somebody signed out does not sign them in again when it comes after that (Codex 2, 3 of the last review)', async () => {
  for (const mood of ['late user me', 'late auth status']) {
    here.meegle.signedInAs(LI)
    here.meegle.mood(mood)
    const { signIn, heard } = start()
    const pending = signIn.account()
    await here.until(() => here.meegle.waits())
    await signIn.out()
    here.meegle.go()
    assert.equal((await pending).is, 'out', mood)
    assert.deepEqual([(await signIn.account()).is, await signIn.login(), heard], ['out', null, [null]], mood)
    here.meegle.mood()
  }
})

test('what was read by a login that is over by the time that it is there is for nobody (Codex 2 of the last review)', async () => {
  const project = here.begin()
  await project.signIn.account()
  let release!: (value: string) => void
  const pending = project.reading(() => new Promise<string>((resolve) => { release = resolve }))
  const writing = project.writing(() => Promise.resolve('written'))
  await project.signOut()
  release('read')
  await assert.rejects(pending, failsAs('tool_signed_out'))
  assert.equal(await writing, 'written', 'what was written is written')
})

test('the team server hears which login is over, later if it is not reached now, and nothing is asked of it by that one', async () => {
  const project = here.begin()
  const { login } = inAs(await project.signIn.account())
  here.server = () => { throw new Error('the server is away') }
  await project.signOut()
  await here.until(() => here.asked.length === 1)
  here.asked.length = 0
  here.server = () => ({})
  await project.tellSignedOut()
  assert.deepEqual(here.asked, [{ method: 'POST', path: 'signed-out', body: { login } }])
  await project.tellSignedOut()
  assert.equal(here.asked.length, 1, 'once')
})
