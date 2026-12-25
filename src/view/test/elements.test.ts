/** The checks of the other tests themselves: one that fails over an element of the page says so, at once and in one line. */
import { Window } from '../../../node_modules/happy-dom/lib/index.js'
import { assert, test } from 'orca/testing'
import './elements'

test('a check in which two elements differ fails with their names, and not with all of the page; the same one is the same', () => {
  const document = new Window().document as unknown as Document
  document.body.innerHTML = '<button class="btn">共享</button><button class="btn">共享</button>'
  const [one, other] = document.querySelectorAll('button')
  const whyNot = (check: () => void) => {
    try {
      check()
    } catch (error) {
      return (error as Error).message
    }
    return ''
  }
  assert.equal(whyNot(() => assert.equal(one, one)), '')
  assert.equal(whyNot(() => assert.deepEqual([{ at: one }, 1], [{ at: one }, 1])), '')
  for (const said of [whyNot(() => assert.equal(one, other)), whyNot(() => assert.equal(one, null)), whyNot(() => assert.deepEqual([{ at: one }, 1], [{ at: other }, 1]))]) {
    assert.ok(said.includes('<button class="btn"> “共享”') && said.length < 1_000, said.slice(0, 2_000))
  }
})
