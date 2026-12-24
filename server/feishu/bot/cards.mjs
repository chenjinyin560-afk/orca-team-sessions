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
/** Words as they are, with nothing read into them: for a command that somebody is asked about. */
const exactly = (text) => ({ tag: 'div', text: { tag: 'plain_text', content: text } })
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

/**
 * What stands under an answer: where it is from, and the way to somebody who knows better. Once one was sent there, that
 * stands in its place, and nobody goes on believing the answer.
 * @param {{ id: string, toName: string | null, wrong: string | null, wrongBy: string | null }} ask
 * @param {{ from: string, isAsking?: boolean, notes?: string[] }} how `isAsking`: somebody pressed that it is wrong, and is to say what is so instead
 */
function footOf(ask, { from, isAsking = false, notes = [] }) {
  const more = notes.map(grey)
  if (ask.wrong) return [{ tag: 'hr' }, markdown(`<font color="red">${SAYS.isWrong(ask.wrongBy, ask.toName).replace(TAGS, '<\u2060')}</font>`, { text_size: 'notation' }), ...more]
  if (!ask.toName) return [{ tag: 'hr' }, grey(from), ...more]
  if (!isAsking) return [{ tag: 'hr' }, beside(grey(from), button(SAYS.wrongTo(ask.toName), { do: 'wrong', ask: ask.id }, 'text')), ...more]
  return [{ tag: 'hr' }, {
    tag: 'form', name: 'wrong', elements: [
      { tag: 'input', name: 'said', required: true, max_length: 500, placeholder: { tag: 'plain_text', content: '你测下来是怎样的' } },
      button(`交给 ${ask.toName}`, { do: 'wrongSaid', ask: ask.id }, 'primary', { name: 'send', form_action_type: 'submit' }),
      grey('单号和这句答案会一起带上')
    ]
  }, ...more]
}

/**
 * An answer, or what goes on until it is there.
 * @param {{ style: 'plain' | 'steps' | 'stream', color: string }} look
 * @param {{ head: string, text: string, steps?: { count: number, lines: string[] } | null, ask: Parameters<typeof footOf>[0], foot: Parameters<typeof footOf>[1] | null, isAtWork?: boolean, grows?: boolean }} what
 *   `text`: all of it, or what the agent is at. `foot`: null as long as there is no answer
 */
export function answerCard({ style, color }, { head, text, steps = null, ask, foot, isAtWork = false, grows = false }) {
  const under = foot ? footOf(ask, foot) : []
  const make = (words) => {
    const [seen, rest] = foot ? parted(asMarkdown(words)) : [isAtWork && style !== 'stream' ? `<font color="grey">${words}</font>` : asMarkdown(words), '']
    const said = [markdown(seen, grows ? { element_id: GROWS } : {}), ...(rest ? [folded(`后面还有 ${rest.length} 个字`, markdown(rest))] : [])]
    const fold = style !== 'plain' && steps && steps.count > 0 ? [foldOf(steps)] : []
    const over = style === 'plain' ? [markdown(`**${asMarkdown(head).replaceAll('*', '＊')}**`)] : []
    return card({ ...(style !== 'plain' && { title: `${head}${isAtWork ? ' · 正在做' : ''}`, color }), elements: [...over, ...said, ...fold, ...under], summary: `${head}：${words}`, grows })
  }
  return fitting(make, text, ask.way === 'copy' ? SAYS.wholeNowhere : SAYS.wholeInOrca)
}

/** What stands on a ticket, said without asking anybody's agent. */
export const ticketCard = (words, ask, foot) => card({ elements: [markdown(asMarkdown(words)), ...footOf(ask, foot)], summary: words })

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
 * @param {{ id: string, name: string, about: string }[]} sessions
 * @param {{ thread?: string | null, held?: string | null }} rest for a topic of its own, and the question that waits for the choice
 */
export function choiceCard(words, sessions, { thread = null, held = null } = {}) {
  const value = { do: 'choose', ...(thread && { thread }), ...(held && { ask: held }) }
  return card({
    elements: [markdown(words), ...sessions.map(({ id, name, about }) => button(`${name}　${about}`, { ...value, session: id }, 'default', { width: 'fill' })), button('+ 新开一个', { ...value, session: 'new' }, 'text', { width: 'fill' })],
    summary: words
  })
}

/**
 * An agent waits for its owner to allow a step, or to answer. All of what it wants to do stands there as it is.
 * @param {{ title: string, what: string | null, code: string | null, options?: string[], isOver?: string }} wait `what`: in words, where it is no command. `isOver`: it is not waited for any more, and why
 * @param {{ yes: object, no: object } | null} presses what the buttons mean; null where only Orca itself can take the answer
 */
export function approvalCard({ title, what, code, options = [], isOver }, presses) {
  const elements = [...(what ? [markdown(asMarkdown(what))] : []), ...(code ? [exactly(code)] : []), ...(options.length > 0 ? [grey(options.map((one, nth) => `${nth + 1}. ${one}`).join('\n'))] : [])]
  if (isOver) elements.push(grey(isOver))
  else if (presses) elements.push(beside(button('批准', presses.yes, 'primary'), button('不同意', presses.no)))
  else elements.push(grey('在 Orca 里点，电脑或手机上都行。'))
  return card({ title, color: isOver ? 'grey' : 'orange', elements, summary: title })
}

/**
 * To the owner of a session: somebody wants to ask their agent.
 * @param {{ who: string, where: string, words: string, name: string | null, offered?: { id: string, name: string }[], askId: string }} asked `name`: null for somebody
 *   outside the team, for whom it is not chosen yet which session answers; then `offered` are the ones that can
 */
export function consentCard({ who, where, words, name, offered = [], askId }) {
  const value = { do: 'let', ask: askId }
  const yes = name === null ? offered.map((one, nth) => button(`让「${one.name}」答他`, { ...value, how: 'always', session: one.id }, nth === 0 ? 'primary' : 'default'))
    : [button(`让「${name}」答他`, { ...value, how: 'always' }, 'primary'), button('只答这一次', { ...value, how: 'once' })]
  const about = name !== null ? [] : [grey(offered.length > 0 ? SAYS.copyForOutsiders : SAYS.noneForOutsiders)]
  return card({
    title: `${who} ${where}，想问你的 AI 一句`, color: 'orange', summary: `${who}：${words}`,
    elements: [markdown(asMarkdown(`“${words}”`)), ...about, beside(...yes, button('不理', { ...value, how: 'no' }))]
  })
}

/**
 * To whoever knows better: an answer was wrong. They can say something under it, in their own name.
 * @param {{ who: string, where?: string, said: string, question: string, answer: string, askId: string, isOver?: string, why?: string }} what `isOver`: what they did about it; `why`: that this did not work, and why
 */
export function wrongCard({ who, where = '', said, question, answer, askId, isOver, why }) {
  return card({
    title: `${who} 说机器人${where}答错了`, color: isOver ? 'grey' : 'orange', summary: `${who}：${said}`,
    elements: [
      markdown(asMarkdown(`“${said}”`)), grey(`他问的是：“${question}”\n机器人答的是：“${answer}”`),
      ...(isOver ? [grey(isOver)] : [...(why ? [markdown(asMarkdown(why))] : []), {
        tag: 'form', name: 'back', elements: [
          { tag: 'input', name: 'said', required: true, max_length: 500, placeholder: { tag: 'plain_text', content: '例如：苹果的还没改好，改好会在单子上写' } },
          button('以我的名义回他', { do: 'back', ask: askId }, 'primary', { name: 'send', form_action_type: 'submit' })
        ]
      }])
    ]
  })
}
