/** By which title a session goes for others. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { ann, bob, name, sayFirst, seenBy, share, until } from './library-scene.mjs'

test('a session goes by the title that it was given as that is written, also where that is only a tag, and by its first words where that is blank', async () => {
  const cases = [
    ['custom-title', '<Select>', '<Select>'], ['ai-title', '<Select>', '<Select>'], ['custom-title', '延迟 <100ms，吞吐 >5k', '延迟 <100ms，吞吐 >5k'],
    ['custom-title', '改  <Select> 用 tulip  marble 42', '改  <Select> 用 tulip  marble 42'], ['custom-title', '  ', '第一句 话']
  ]
  for (const [type, title, seen] of cases) {
    sayFirst('第一句  <b>话</b>')
    name(type, title)
    const { sharedId } = await share()
    assert.equal((await seenBy(bob))[0].title, seen, `${type} “${title}”`)
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
    await sleep(500)
  }
})

test('a session whose title is only a tag is shared under it', async () => {
  name('custom-title', '<Select>')
  await share()
  await until(async () => (await seenBy(ann))[0]?.title === '<Select>')
})
