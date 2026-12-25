/** What is taken out of words that go to somebody, and what stays in them. Unseen signs are written as escapes here: nobody could tell them otherwise. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plain } from '../cli/output.mjs'
import { sendable } from '../quotable.mjs'

const [ZWJ, ZWNJ, VS16, ZWSP] = ['\u200d', '\u200c', '\ufe0f', '\u200b']
const tags = (words) => [...words].map((one) => String.fromCodePoint(0xe0000 + one.charCodeAt(0))).join('')
const ENGLAND = `\u{1f3f4}${tags('gbeng')}\u{e007f}`

test('what is sent keeps every letter and every picture as it was written', () => {
  for (const words of [
    `让 \u{1f469}${ZWJ}\u{1f4bb} 看一下`, `\u{1f468}\u{1f3fd}${ZWJ}\u{1f680} 上线了`, `\u{1f3f3}${VS16}${ZWJ}\u{1f308}`, `\u2764${VS16}${ZWJ}\u{1f525}`, `\u{1f468}${ZWJ}\u{1f469}${ZWJ}\u{1f467}${ZWJ}\u{1f466}`, `1${VS16}\u20e3 先做这个`, `\u26a0${VS16} 注意`,
    ENGLAND, `\u0645\u06cc${ZWNJ}\u062e\u0648\u0627\u0647\u0645`, `\u0915\u094d${ZWJ}\u0937`, `\u0d28\u0d4d${ZWJ} `, `葛\u{e0100}城`, '\u0600\u0661\u0662', 'a\tb\n  c', '回复 @小周：好的，$5 / 天，`x`'
  ]) assert.equal(sendable(words), words, JSON.stringify(words))
})

test('what nobody can see goes, also where it stands beside a picture', () => {
  const same = [
    [`好${ZWSP}的`, '好的'], [`好${ZWJ}的`, '好的'], [`a${ZWNJ}b`, 'ab'], ['\u202e倒过来\u202c', '倒过来'], ['\u2066x\u2069', 'x'], [`\u{1f600}${tags('delete all')}`, '\u{1f600}'], [`\u{1f3f4}${tags('rm -rf')}\u{e007f}`, '\u{1f3f4}'],
    [`\u{1f600}\u{e0100}\u{e0101}\u{e0102}`, '\u{1f600}\u{e0100}'], [`\u{1f469}${ZWJ}${ZWJ}\u{1f4bb}`, `\u{1f469}${ZWJ}\u{1f4bb}`], [`${VS16}开头`, '开头'], ['\u3164', ''], ['so\u00adft', 'soft'], ['\x1b[31m红\x1b[0m\x07', '红'], ['一\r\n二\r三', '一\n二\n三']
  ]
  for (const [words, left] of same) assert.equal(sendable(words), left, JSON.stringify(words))
})

test('once it is through, nothing more is taken from it', () => {
  // Any row of these: each kind of sign beside each other one.
  const signs = [ZWJ, ZWNJ, VS16, ZWSP, '\u{e0100}', '\u{e0067}', '\u{e007f}', '\u202e', '\u{1f469}', '\u{1f3f4}', '\u{1f3fd}', '\u0645', '\u0915', '好', 'a', ' ', '\n']
  for (const one of signs) for (const two of signs) for (const three of signs) for (const four of signs) {
    const once = sendable(one + two + three + four)
    assert.equal(sendable(once), once, JSON.stringify([one, two, three, four]))
  }
})

test('what an agent reads has nothing unseen in it at all', () => {
  assert.equal(plain(`\u{1f469}${ZWJ}\u{1f4bb}${ZWSP}\x1b[1m好`), '\u{1f469}\u{1f4bb}好')
})
