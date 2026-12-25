/** Where nothing but Enter would send words into the terminal of a session, whoever may write there reads that before they write: see `whyOnlyEnter` in host/send-key.mjs. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queueScene } from './queue-scene.mjs'
import { teamServer } from './team-server.mjs'

const { play } = queueScene(teamServer({ log: console.error }))

test('its computer says why no words get in: its owner and whoever may write there hear that, for as long as it runs in a terminal', async () => {
  const { li, wang, zhou, at, hostId } = await play()
  const says = (about) => li.call('PUT', `${at}/state`, { hostId, state: 'idle', ...about })
  const heard = () => Promise.all([li, wang, zhou].map(async (person) => (await person.call('GET', at)).noKey))
  assert.deepEqual(await heard(), [undefined, undefined, undefined])
  for (const noKey of ['old', 'changed']) {
    await says({ noKey })
    assert.deepEqual(await heard(), [noKey, noKey, undefined], 'who may only read is told that')
  }
  await says({ noKey: 'old', inChat: true })
  assert.deepEqual(await heard(), [undefined, undefined, undefined], 'a chat of Orca’s needs no key')
  await says({ noKey: 'old', state: 'closed' })
  assert.deepEqual(await heard(), [undefined, undefined, undefined])
  await says({ noKey: 'something else' })
  assert.deepEqual(await heard(), [undefined, undefined, undefined])
  await says({ noKey: 'old' })
  await says({})
  assert.deepEqual(await heard(), [undefined, undefined, undefined], 'as from a program of before, or once Claude was updated')
})
