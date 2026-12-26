/**
 * The page of administrators: the way in, the pages with their names on the left, and what is open beside a list. Each page is an object with what it reads and how it is
 * drawn; which one is on screen stands behind the `#` of the address. Everything is read again every 20 seconds while somebody can see it.
 */
import { change, enter, read } from './asking.js'
import { bots } from './bots.js'
import { failures } from './failures.js'
import { members } from './members.js'
import { now } from './now.js'
import { button, draw, empty, h, tag } from './parts.js'

const [AGAIN, TOLD] = [20_000, 4_000]
/** What the plugin brings along behind the `#`. The name of a page is shorter. */
const PASS = /^#([\w-]{43})$/

/** @typedef {{ name: string, title: string, read: () => Promise<unknown>, about: (data: any) => unknown, head?: () => unknown, bar?: (data: any) => unknown, body: (data: any) => unknown, side?: (data: any) => { title: unknown, body: unknown, foot?: unknown } | null, close?: () => void }} Page */
/** What the pages are given: `draw` after something of theirs changed, `reload` where what is there has to be read, `tell` for what went well. */
const app = { draw: () => show(), reload: () => load(), tell, me: null }
/** @type {Page[]} */
const PAGES = [now(app), failures(app), members(app), bots(app)]

/** Page -> what was read of it last, and why it could not be read since. */
const known = new Map(PAGES.map((page) => [page, { data: null, failure: '' }]))
let [out, told, timer, newest] = ['', '', 0, 0]
const root = document.getElementById('page')
const pageNow = () => PAGES.find(({ name }) => location.hash === `#${name}`) ?? PAGES[0]

window.addEventListener('hashchange', () => (PASS.test(location.hash) ? void begin() : void load()))
document.addEventListener('visibilitychange', () => { if (!document.hidden && app.me) void load() })
document.addEventListener('keydown', ({ key }) => { if (key === 'Escape') close() })
void begin()

async function begin() {
  const pass = PASS.exec(location.hash)?.[1]
  if (pass) history.replaceState(null, '', location.pathname) // before anything else: it is not to stand there
  let failure = null
  try {
    if (pass) await enter(pass).catch((error) => { failure = error })
    app.me = await read('api/me')
  } catch (error) {
    // Whoever is signed in here already gets in also with a link that is over.
    return leave(failure ?? error)
  }
  out = ''
  await load()
}

/** Whoever is not signed in reads how to get in, and nothing that was on screen stays there. */
function leave({ message }) {
  clearTimeout(timer)
  app.me = null
  out = message
  for (const page of PAGES) {
    page.close?.()
    known.set(page, { data: null, failure: '' })
  }
  show()
}

/** Reads what is on screen. An answer to an older question comes too late. */
async function load() {
  clearTimeout(timer)
  const [page, mine] = [pageNow(), ++newest]
  show()
  try {
    const data = await page.read()
    if (mine !== newest || !app.me) return
    known.set(page, { data, failure: '' })
  } catch (error) {
    if (mine !== newest) return
    if (error.code === 'signed_out') return leave(error)
    known.set(page, { ...known.get(page), failure: error.message })
  }
  show()
  timer = setTimeout(again, AGAIN)
}

function again() {
  if (document.hidden) return // read once it is looked at
  void load()
}

function tell(words) {
  told = words
  show()
  setTimeout(() => {
    if (told !== words) return
    told = ''
    show()
  }, TOLD)
}

/** What is open beside the list goes, and whoever is at the keyboard is back in the row that it was opened from. */
function close() {
  const row = document.querySelector('tr.open')
  pageNow().close?.()
  show()
  row?.focus()
}

async function signOut() {
  try {
    await change('leave')
    leave({ message: '已退出。再从插件里点“打开管理后台”进来' })
  } catch (error) {
    error.code === 'signed_out' ? leave(error) : tell(`没有退出：${error.message}`)
  }
}

function show() {
  if (!app.me) return draw(root, out && h('div', { class: 'out' }, h('h1', null, '团队会话 • 管理'), h('p', null, `${out}。`), h('p', { class: 'muted' }, '在 Orca 的“团队会话”里：右上角齿轮 → 设置和成员 → 打开管理后台。只有管理员有这个按钮。')))
  const page = pageNow()
  const { data, failure } = known.get(page)
  const wasOpen = document.querySelector('.side') !== null
  const side = data === null ? null : page.side?.(data)
  draw(root,
    h('div', { class: 'app' },
      h('div', { class: 'left' }, h('div', { class: 'brand' }, '团队会话 • 管理'),
        h('nav', { 'aria-label': '页面' }, PAGES.map(({ name, title }) => h('a', { key: name, href: `#${name}`, 'aria-current': name === page.name && 'page' }, title)))),
      h('div', { class: 'right' },
        h('div', { class: 'top' }, h('span', null, app.me.name), tag('', '管理员'), h('button', { type: 'button', class: 'plain', onclick: () => void signOut() }, '退出')),
        h('main', { key: page.name },
          h('div', { class: 'head' }, h('div', { class: 'grow' }, h('h1', null, page.title), h('p', null, data === null ? '' : page.about(data))), page.head?.()),
          failure && h('div', { class: 'failure', role: 'alert' }, `没有读到：${failure}。${data === null ? '' : '下面是上一次读到的。'}`, button({ name: '再试一次', onDo: () => void load() })),
          data === null ? !failure && empty('正在读…') : [page.bar && h('div', { class: 'bar' }, page.bar(data)), page.body(data)]))),
    side && h('aside', { class: 'side', role: 'dialog', 'aria-label': '详情' },
      h('header', null, h('div', { class: 'grow' }, side.title), h('button', { type: 'button', class: 'plain close', 'aria-label': '关掉', onclick: close }, '✕')),
      h('div', { class: 'inside' }, side.body), side.foot && h('footer', null, side.foot)),
    told && h('div', { class: 'told', role: 'status' }, told))
  if (side && !wasOpen) document.querySelector('.side .close').focus()
}
