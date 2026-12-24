/** The two cuts of a long text, and how what is left says how much more there was. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OLD_RESULT, shorten, shortenResult, withNote } from '../cut.mjs'

const result = (text, more) => ({ t: 'result', id: 't', text, ...(more && { more }) })
const noted = (more) => `\n…（太长，后面 ${more} 个字没有共享）`

test('a result says in `more` how much of it is not there, whichever cut left that out and however often', () => {
  const long = '长'.repeat(250_000)
  const once = shortenResult(result(long))
  assert.deepEqual([once.text, once.more], [long.slice(0, 200_000), 50_000])
  const twice = shortenResult(once, OLD_RESULT)
  assert.deepEqual(twice, result(long.slice(0, 2_000), 248_000))
  assert.deepEqual(shortenResult(result('短'), OLD_RESULT), result('短'), 'what is short enough stays as it is')
  // An older program wrote at the end of a result what it had cut from it: the server still has such results.
  assert.deepEqual(shortenResult(result(`${long.slice(0, 200_000)}${noted(50_000)}`), OLD_RESULT), twice)
})

test('neither cut goes through a marker: what stands for something that was left out is kept whole', () => {
  const marker = '[REDACTED:env:DB_PASSWORD]'
  for (const [limit, cut] of [[OLD_RESULT, (text) => shortenResult(result(text), OLD_RESULT)], [200_000, (text) => shortenResult(result(text))]]) {
    /** Text that ends in the marker, with `inside` characters of the marker before the place of the cut. */
    const upTo = (inside) => `${'长'.repeat(limit - inside)}${marker}`
    for (const inside of [1, 13, marker.length - 1, marker.length]) assert.deepEqual(cut(`${upTo(inside)} 后面还有`), result(upTo(inside), 5), `${limit}: ${inside} of the marker before the cut`)
    assert.deepEqual(cut(upTo(1)), result(upTo(1)), 'after a marker at the very end, nothing is left to cut')
    assert.equal(cut(`${'长'.repeat(limit - 5)}[不是标记] 后面`).text, `${'长'.repeat(limit - 5)}[不是标记`, 'what only begins like one is cut like any text')
  }
  const before = '长'.repeat(200_000 - 13)
  assert.equal(shorten(`${before}${marker} 后面还有`), `${before}${marker}${noted(5)}`, 'nor does the cut of any other text')
  assert.equal(shorten(`${before}${marker}`), `${before}${marker}`)
})

test('any other text that is too long says at its end how much more there was, and so does a result for an agent that goes on from it', () => {
  const long = '长'.repeat(200_007)
  assert.equal(shorten(long), `${long.slice(0, 200_000)}${noted(7)}`)
  assert.equal(shorten('短'), '短')
  assert.deepEqual([withNote(result('开头', 7)), withNote(result('全部'))], [`开头${noted(7)}`, '全部'])
})
