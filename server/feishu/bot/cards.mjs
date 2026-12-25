/**
 * What a message of a bot looks like. All of them are Feishu's cards of the second kind (Feishu 7.20 and later show all of
 * one): only a card can have a button, and under each answer there is one for whoever knows better.
 *
 * What a press on a button means stands in its `value`: `{ do: …, ask: … }`, which `presses.mjs` reads. A card in a group is
 * the same card for everybody who sees it.
 */
import { readablePaths } from '../../../host/clean.mjs'
import { SAYS } from './words.mjs'

/** Feishu takes 30 KB in one message; what it adds itself needs some of that. */
const MOST_BYTES = 24 * 1024
/** Feishu refuses a card with more tables than this. */
const MOST_TABLES = 5
/** So much of a long answer is in sight, and the rest is folded away under it: a group is not to scroll past a page of text. */
const IN_SIGHT = 1_200
const SUMMARY = 60
/** The text that grows in a card of the kind `stream`. */
export const GROWS = 'answer'
export const COLORS = ['blue', 'green', 'orange', 'purple', 'grey']

/** Its own signs in a text: Feishu would show them as what they mean, and one of them calls everybody in the group. */
const TAGS = /<(?=\/?(?:at|font|link|text_tag|number_tag|person|local_datetime|img|audio|record|a|raw)\b)/gi
/** A table's second line, by which it is one. */
const TABLE = /^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+\|?[ \t]*$/

/** What an agent or a person wrote, as Feishu's Markdown: without what Feishu refuses a whole card for, and with nothing in it that calls anybody. */
export function asMarkdown(text) {
  const plain = readablePaths(text).replace(TAGS, '<\u2060').replace(/!\[([^\]\n]*)\]\(([^)\s]+)[^)\n]*\)/g, (_, name, address) => `[${name || '图片'}](${address})`)
  let tables = 0
  let isExtra = false
  const lines = []
  const all = plain.split('\n')
  all.forEach((line, nth) => {
    const begins = TABLE.test(all[nth + 1] ?? '') && line.includes('|')
    if (begins && ++tables > MOST_TABLES && !isExtra) {
      isExtra = true
      lines.push('```')
    } else if (isExtra && !line.includes('|')) {
      isExtra = false
      lines.push('```')
    }
    lines.push(line)
  })
  if (isExtra) lines.push('```')
  return lines.join('\n')
}

export const markdown = (content, more = {}) => ({ tag: 'markdown', content, ...more })
const grey = (words) => markdown(`<font color="grey">${words.replace(TAGS, '<\u2060')}</font>`, { text_size: 'notation' })
/** @param {'default' | 'primary' | 'danger' | 'text'} [look] */
export const button = (words, value, look = 'default', more = {}) => ({
  tag: 'button', type: look, size: 'small', text: { tag: 'plain_text', content: words }, behaviors: [{ type: 'callback', value }], ...more
})
const beside = (...elements) => ({ tag: 'column_set', flex_mode: 'flow', horizontal_spacing: '8px', columns: elements.map((element) => ({ tag: 'column', width: 'auto', elements: [element] })) })

/** @param {{ title?: string, color?: string, elements: object[], summary: string, grows?: boolean }} what `summary`: what the list of chats shows */
export function card({ title, color = 'blue', elements, summary, grows = false }) {
  return {
    type: 'interactive',
    content: {
      schema: '2.0',
      config: { update_multi: true, summary: { content: [...summary.replace(/\s+/g, ' ')].slice(0, SUMMARY).join('') }, ...(grows && { streaming_mode: true }) },
      ...(title && { header: { title: { tag: 'plain_text', content: title }, template: color } }),
      body: { elements }
    }
  }
}
const sizeOf = ({ content }) => Buffer.byteLength(JSON.stringify(content))

/** A few words of the bot itself. @param {object[]} [more] buttons under them */
export const note = (words, ...more) => card({ elements: [markdown(asMarkdown(words)), ...(more.length > 0 ? [beside(...more)] : [])], summary: words })

/** Folded away under a few words that say what it is. */
const folded = (title, element) => ({
  tag: 'collapsible_panel', expanded: false, header: { title: markdown(`<font color="grey">${title}</font>`, { text_size: 'notation' }), icon: { tag: 'standard_icon', token: 'down-small-ccm_outlined' }, icon_position: 'left', icon_expanded_angle: 180 },
  elements: [element]
})
/** What was done. */
const foldOf = ({ count, lines }) => folded(`做了 ${count} 步`, grey(lines.join('\n')))

/** A long text in two, between two paragraphs and never inside of a piece of code. @returns {[string, string]} the second is empty where it is short, or where there is no such place */
function parted(text) {
  if (text.length <= IN_SIGHT * 1.5) return [text, '']
  let [isCode, length, cut] = [false, 0, 0]
  for (const line of text.split('\n')) {
    length += line.length + 1
    if (length > IN_SIGHT) break
    if (/^\s*(?:```|~~~)/.test(line)) isCode = !isCode
    else if (!isCode && line.trim() === '') cut = length
  }
  return cut > IN_SIGHT / 4 ? [text.slice(0, cut).trimEnd(), text.slice(cut)] : [text, '']
}

/** What stands under an answer: where it is from. Whoever knows better says so under it, and the session answers that. @param {{ from: string, notes: string[] }} how */
const footOf = ({ from, notes }) => [{ tag: 'hr' }, grey(from), ...notes.map(grey)]

/**
 * An answer, or what goes on until it is there.
 * @param {{ style: 'plain' | 'steps' | 'stream', color: string }} look
 * @param {{ head: string, text: string, steps?: { count: number, lines: string[] } | null, ask: { way: string | null }, foot: Parameters<typeof footOf>[0] | null, isAtWork?: boolean, grows?: boolean }} what
 *   `text`: all of it, or what the agent is at. `foot`: null as long as there is no answer
 */
export function answerCard({ style, color }, { head, text, steps = null, ask, foot, isAtWork = false, grows = false }) {
  const under = foot ? footOf(foot) : []
  const make = (words) => {
    const [seen, rest] = foot ? parted(asMarkdown(words)) : [isAtWork && style !== 'stream' ? `<font color="grey">${words}</font>` : asMarkdown(words), '']
    const said = [markdown(seen, grows ? { element_id: GROWS } : {}), ...(rest ? [folded(`后面还有 ${rest.length} 个字`, markdown(rest))] : [])]
    const fold = style !== 'plain' && steps && steps.count > 0 ? [foldOf(steps)] : []
    const over = style === 'plain' ? [markdown(`**${asMarkdown(head).replaceAll('*', '＊')}**`)] : []
    return card({ ...(style !== 'plain' && { title: `${head}${isAtWork ? ' · 正在做' : ''}`, color }), elements: [...over, ...said, ...fold, ...under], summary: `${head}：${words}`, grows })
  }
  return fitting(make, text, ask.way === 'copy' ? SAYS.wholeNowhere : SAYS.wholeInOrca)
}

/** A question did not get to whoever answers, or may not have: whoever asked can have it sent once more. */
export const sendAgain = ({ id }, words = '重新发送') => button(words, { do: 'now', ask: id })

/** Feishu makes a sound for a new message, and none for a card that has become another one. */
export const callFor = (openId, words) => ({ type: 'text', content: { text: `<at user_id="${openId}"></at> ${words}` } })
/** A card that was made before, by its name. */
export const cardNamed = (cardId) => ({ type: 'interactive', content: { type: 'card', data: { card_id: cardId } } })

/** As much of a text as fits: one that is too long keeps its beginning, and says where all of it is. (Not as a file beside it: the bot would need one more right for that, and a whole copy would lie in Feishu for whoever is ever in that group.) */
function fitting(make, text, where) {
  let whole = make(text)
  for (let most = MOST_BYTES; sizeOf(whole) > MOST_BYTES && most > 256; most = Math.floor(most * 0.8)) {
    whole = make(`${Buffer.from(text).subarray(0, most).toString('utf8').replace(/\ufffd+$/, '')}\n\n${where}`)
  }
  return whole
}

/**
 * The sessions to choose from, each a button.
 * @param {string} words over them
 * @param {{ which: object, name: string, about: string }[]} sessions `which`: how the button says which one it is
 * @param {{ thread?: string | null, held?: string | null, next?: number }} rest for a topic of its own, and the question that waits for the choice; `next`: from which one on there are more
 */
export function choiceCard(words, sessions, { thread = null, held = null, next = 0 } = {}) {
  const value = { do: 'choose', ...(thread && { thread }), ...(held && { ask: held }) }
  return card({
    elements: [markdown(words), ...sessions.map(({ which, name, about }) => button(`${name}　${about}`, { ...value, ...which }, 'default', { width: 'fill' })), ...(next ? [button('再看几个', { ...value, do: 'swap', from: next }, 'text', { width: 'fill' })] : []), button('+ 新开一个', { ...value, session: 'new' }, 'text', { width: 'fill' })],
    summary: words
  })
}
