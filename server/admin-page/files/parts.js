/**
 * What the page is drawn with. `h` says what is to be there, and `draw` changes what is there into that, and nothing else of it: so what is read
 * again every few seconds neither jumps, nor takes the focus or what is marked. Whatever comes from data is text, and is only ever put there as text.
 */

/** @param {string} tag @param {object | null} props `key`: which one it is among others beside it; `on…`: what is done then; any other is an attribute, left out where it is false */
export const h = (tag, props, ...children) => ({ tag, props: props ?? {}, children })

const isText = (one) => typeof one !== 'object'
const isSame = (node, one) => (isText(one) ? node?.nodeType === Node.TEXT_NODE : node?.drawn !== undefined && node.drawn.tag === one.tag && node.drawn.props.key === one.props.key)

/** @param {Element} parent @param {...unknown} children made by `h`, words, or lists of them; what is null, undefined, false or '' is not there */
export function draw(parent, ...children) {
  const wanted = children.flat(Infinity).filter((one) => one !== null && one !== undefined && one !== false && one !== '')
  const byKey = new Map([...parent.childNodes].filter((node) => node.drawn?.props.key !== undefined).map((node) => [node.drawn.props.key, node]))
  let next = parent.firstChild
  for (const one of wanted) {
    const there = !isText(one) && one.props.key !== undefined ? byKey.get(one.props.key) : next
    const node = isSame(there, one) ? there : isText(one) ? document.createTextNode('') : document.createElement(one.tag)
    if (node === next) next = next.nextSibling
    else parent.insertBefore(node, next)
    if (isText(one)) say(node, String(one))
    else change(node, one)
  }
  while (next) {
    const after = next.nextSibling
    next.remove()
    next = after
  }
}

function say(node, words) {
  if (node.data !== words) node.data = words
}

function change(node, one) {
  const before = node.drawn?.props ?? {}
  for (const name of new Set([...Object.keys(before), ...Object.keys(one.props)])) {
    const value = one.props[name]
    if (name === 'key' || name === 'value') continue
    if (name.startsWith('on')) node[name.toLowerCase()] = value ?? null
    else if (value === undefined || value === null || value === false) node.removeAttribute(name)
    else if (value !== before[name]) node.setAttribute(name, value === true ? '' : String(value))
  }
  node.drawn = { tag: one.tag, props: one.props }
  draw(node, one.children)
  // Of a list to choose from, once there is something to choose.
  if (one.props.value !== undefined && node.value !== String(one.props.value)) node.value = String(one.props.value)
}

// ----- what several pages have -----

export const tag = (tone, ...words) => h('span', { class: `tag ${tone}` }, words)
export const muted = (...words) => h('span', { class: 'muted' }, words)

/** @param {{ name: string, onDo: () => void, tone?: 'pri' | 'danger' | '', isBusy?: boolean, going?: string }} button `going`: what stands there while it is being done */
export const button = ({ name, onDo, tone = '', isBusy = false, going = name }) => h('button', { type: 'button', class: `button ${tone}`, disabled: isBusy, onclick: onDo }, isBusy ? going : name)

/** @param {{ label: string, value: string, choices: [value: string, words: string][], onChoose: (value: string) => void }} list */
export const choice = ({ label, value, choices, onChoose }) => h('select', { 'aria-label': label, title: label, value, onchange: (event) => onChoose(event.target.value) },
  choices.map(([one, words]) => h('option', { key: one, value: one }, words)))

/**
 * @param {{ label: string, columns: [name: string, width: string][], rows: { key: string, cells: unknown[], isOpen?: boolean, onOpen?: () => void }[] }} table `width`: a class of look.css
 */
export const table = ({ label, columns, rows }) => h('table', { 'aria-label': label },
  h('thead', null, h('tr', null, columns.map(([name, width]) => h('th', { key: name, scope: 'col', class: width }, name)))),
  h('tbody', null, rows.map(({ key, cells, isOpen, onOpen }) => h('tr', {
    key, class: `${onOpen ? 'opens' : ''} ${isOpen ? 'open' : ''}`, tabindex: onOpen && '0', onclick: onOpen,
    onkeydown: onOpen && ((event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onOpen() })
  }, cells.map((cell) => h('td', null, cell))))))

export const section = (title, about, ...children) => h('section', { key: title }, h('div', { class: 'title' }, h('h2', null, title), about && h('p', null, about)), children)
export const facts = (...rows) => h('dl', null, rows.filter(Boolean).map(([name, ...what]) => [h('dt', { key: `${name} name` }, name), h('dd', { key: name }, what)]))
export const empty = (...words) => h('p', { class: 'empty' }, words)
/** What did not work, in the place where it was tried. */
export const wrong = (words) => words && h('p', { class: 'wrong', role: 'alert' }, words)

/** Words to pass on, with the button that copies them. A page that is not opened by https has only the older way of copying. */
export function copied(words, { name = '复制', onDone }) {
  const copy = async () => onDone(await navigator.clipboard?.writeText(words).then(() => true, () => false) || copiedAsBefore(words))
  return button({ name, onDo: () => void copy() })
}

function copiedAsBefore(words) {
  const field = Object.assign(document.createElement('textarea'), { value: words, readOnly: true, className: 'away' })
  const before = document.activeElement
  document.body.append(field)
  field.select()
  const isCopied = document.execCommand('copy')
  field.remove()
  before?.focus?.()
  return isCopied
}
