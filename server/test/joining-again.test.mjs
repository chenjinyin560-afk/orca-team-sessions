/**
 * Joining when the answer to it is lost: whoever asks brings what they will sign in with, and asks once more with the same.
 * Function review of 12-24, 待办和加入 6: the code was used up, and nobody was in.
 */
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { refused, teamServer } from './team-server.mjs'

const team = teamServer()
const ownToken = () => `ots_${randomBytes(32).toString('base64url')}`
const use = (said) => team.guest().call('POST', '/api/join', said)
const people = async (admin) => (await admin.call('GET', '/api/users')).map(({ name }) => name).toSorted()

test('asked again with the same, they are in once: as one person, by one login; with another one, the code is over', async () => {
  const ann = await team.join('安', 'setup')
  const { code } = await ann.call('POST', '/api/invites')
  const token = ownToken()
  for (let times = 0; times < 3; times++) assert.deepEqual(await use({ code, name: '博', as: null, token }), { token })
  assert.deepEqual(await people(ann), ['博', '安'].toSorted())
  await assert.rejects(use({ code, name: '丹', as: null, token: ownToken() }), refused('bad_code'))
  await assert.rejects(use({ code, name: '丹', as: null }), refused('bad_code'))
})

test('a login that is over lets nobody in again, and what is no such thing is refused before the code is used', async () => {
  const ann = await team.join('安', 'setup')
  const { code } = await ann.call('POST', '/api/invites')
  for (const token of ['', 'ots_short', 7, `${ownToken()}x`, null]) await assert.rejects(use({ code, name: '博', as: null, token }), refused('bad_input'), String(token))
  const token = ownToken()
  await use({ code, name: '博', as: null, token })
  const bob = Object.assign(team.guest(), { token })
  const { id } = await bob.call('GET', '/api/me')
  await bob.call('POST', '/api/logout')
  await assert.rejects(use({ code, name: '博', as: null, token }), refused('bad_code'))
  const { code: again } = await ann.call('POST', `/api/users/${id}/relogin`)
  assert.deepEqual(await use({ code: again, as: id, token }), { token }, 'a new code does')
})
