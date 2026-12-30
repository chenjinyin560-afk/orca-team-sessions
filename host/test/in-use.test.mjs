/** On Windows another program that has a file open keeps it from being renamed, for a moment: that is waited for. Elsewhere, and where it goes on, it is an error like any other. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { onceFree, onceFreeNow } from '../in-use.mjs'

const inUse = (code = 'EPERM') => Object.assign(new Error(code), { code })
/** In use for so many times that it is tried. */
function busy(times, code) {
  const said = { tried: 0 }
  said.work = () => {
    if (++said.tried <= times) throw inUse(code)
    return 'done'
  }
  return said
}

test('it is tried again while somebody has it open, and done as soon as it is free', async () => {
  for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
    const [one, now] = [busy(3, code), busy(3, code)]
    assert.deepEqual([await onceFree(async () => one.work(), 'win32'), one.tried, onceFreeNow(now.work, 'win32'), now.tried], ['done', 4, 'done', 4])
  }
})

test('one that stays in use, or that is refused for another reason or on another system, is an error', async () => {
  const always = busy(100)
  await assert.rejects(onceFree(async () => always.work(), 'win32'), { code: 'EPERM' })
  assert.equal(always.tried, 6, 'about a second and a half')
  for (const [code, platform] of [['ENOENT', 'win32'], ['EPERM', 'linux'], ['EACCES', 'darwin']]) {
    const one = busy(1, code)
    await assert.rejects(onceFree(async () => one.work(), platform), { code })
    assert.throws(() => onceFreeNow(busy(1, code).work, platform), { code })
    assert.equal(one.tried, 1)
  }
})
