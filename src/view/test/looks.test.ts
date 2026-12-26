/** What goes wrong in panel.css without a word: no test sees the page drawn. */
import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'

test('a class that has looks of its own does not say on another element how that one is now: it would bring its size along', () => {
  const css = readFileSync(new URL('../panel.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, '')
    .replace(/:not\([^)]*\)/g, '') // what an element is not, brings nothing along
  const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap(([, before]) => before.split(',')).map((one) => one.trim())
  const alone = new Set(selectors.flatMap((one) => /^\.([\w-]+)$/.exec(one)?.[1] ?? []))
  const second = selectors.flatMap((one) => one.split(/[\s>+~]+/)).flatMap((element) => [...element.matchAll(/\.([\w-]+)/g)].slice(1).map(([, name]) => [element, name]))
  assert.ok(alone.has('toast') && second.some(([element]) => element === '.toast.warn'), 'the rules are read')
  assert.deepEqual(second.filter(([, name]) => alone.has(name)), [])
})
