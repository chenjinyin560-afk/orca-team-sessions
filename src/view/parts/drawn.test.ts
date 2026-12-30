/**
 * The page is drawn once what changed it is through. Found in the real panel on 12-24: 停止共享 and 取消 / 保存 stood there a
 * second time, in the corner, and could not be pressed: a part of 知识 in that dialog asks for its page as soon as it is on
 * screen, and Preact had it do so in the middle of drawing the dialog.
 */
import { Window } from '../../../node_modules/happy-dom/lib/index.js'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { html, render, useEffect, useState } from '../lib/preact-htm.mjs'
import { settle } from '../test/kit'
import { drawnLater, onceDrawn } from './drawn'

let root: HTMLElement
beforeEach(() => {
  const window = new Window()
  ;(globalThis as { document?: Document }).document = window.document as unknown as Document
  document.body.innerHTML = '<div id="root"></div>'
  root = document.getElementById('root')!
})
afterEach(() => render(null, root))

test('a part that changes something as soon as it is on screen, while what is around it is drawn anew: everything is there once', async () => {
  let known = 0
  const Asks = () => {
    useEffect(() => {
      known++
      drawing.ask()
    }, [])
    return html`<i>${known}</i>`
  }
  const Around = () => {
    const [name, setName] = useState('一')
    return html`<div class="box"><button onClick=${() => setName('二')}>${name}</button><${Asks} /><p>保存</p></div>`
  }
  const drawing = drawnLater(() => render(html`<div class="page"><${Around} /></div>`, root))
  drawing.ask()
  await Promise.resolve()
  assert.equal(known, 0, 'the part has not had its turn yet')
  root.querySelector('button')!.click()
  await settle()
  assert.deepEqual([known, root.querySelector('i')?.textContent, root.querySelector('button')?.textContent], [1, '1', '二'])
  assert.deepEqual(['.page', '.box', 'button', 'p'].map((what) => root.querySelectorAll(what).length), [1, 1, 1, 1])
})

test('all that changes in one go is drawn once, before whoever goes on with what is drawn; and nothing any more once it was stopped', async () => {
  const done: string[] = []
  const drawing = drawnLater(() => done.push('drawn'))
  drawing.ask()
  drawing.ask()
  onceDrawn(() => done.push('gone on'))
  assert.deepEqual(done, [], 'not in the middle of what changes it')
  await settle()
  assert.deepEqual(done, ['drawn', 'gone on'])
  drawing.ask()
  drawing.stop()
  await settle()
  assert.equal(done.length, 2)
})
