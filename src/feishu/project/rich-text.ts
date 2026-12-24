/**
 * What is written on a defect and in its comments: Markdown, with notes of Feishu's own behind pictures and mentions,
 * `![](address)<!-- image:{…} -->` and `@小李<!-- mention:{…} -->`. People read it without the notes, and change it without
 * seeing them; what is saved has them again. Also used by the panel, so nothing of Node's own is in here.
 */

const PICTURE = /!\[([^\]\n]*)\]\(([^)\s]*)\)(<!--[\s\S]*?-->)?/g
const MENTION = /@([^\s@<]+)<!--\s*mention:[\s\S]*?-->/g
const NOTE = /<!--[\s\S]*?-->/g
/** What Feishu writes for colours, sizes and underlined words, which the panel does not draw. */
const STYLE = /<\/?(?:span|u)(?:\s[^>]*)?>/g
/** Stands in the place of a picture while somebody changes the text around it. */
const PLACE = /\[图(\d+)(?:：[^\]\n]*)?\]/g

const placeOf = (at: number, name: string) => `[图${at}${name ? `：${name}` : ''}]`

/** A piece of a text: words as Markdown, or a picture that has to be downloaded. */
export type Part = { words: string } | { picture: { name: string; address: string } }

/** For reading, in the order in which it stands there. */
export function partsOf(text: string): Part[] {
  const parts: Part[] = []
  let from = 0
  const say = (words: string) => {
    const plain = words.replace(NOTE, '').replace(STYLE, '').trim()
    if (plain) parts.push({ words: plain })
  }
  for (const found of text.matchAll(PICTURE)) {
    say(text.slice(from, found.index))
    parts.push({ picture: { name: found[1], address: found[2] } })
    from = found.index + found[0].length
  }
  say(text.slice(from))
  return parts
}

/** In one line and without any marks: for a row that has room for a few words. */
export const inOneLine = (text: string): string => (
  text.replace(PICTURE, '［图片］').replace(NOTE, '').replace(STYLE, '').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim()
)

export const picturesIn = (text: string): { name: string; address: string }[] => partsOf(text).flatMap((part) => ('picture' in part ? [part.picture] : []))

/** Whom a comment speaks to with an @, by what Feishu calls them there: another key than the one of a person elsewhere. */
export const mentionedIn = (text: string): string[] => [...text.matchAll(/<!--\s*mention:(\{[\s\S]*?\})\s*-->/g)].flatMap(([, json]) => {
  try {
    const { id } = JSON.parse(json)
    return typeof id === 'string' ? [id.replace('lark_user_id_', '')] : []
  } catch {
    return []
  }
})

/** For changing it by hand: each picture is a word in brackets then, and a mention is the name alone. `kept`: what `written` puts back. */
export type Editable = { text: string; pictures: string[]; mentions: Record<string, string> }
export function editable(raw: string): Editable {
  const pictures: string[] = []
  const mentions: Record<string, string> = {}
  const text = raw
    .replace(PICTURE, (whole, name: string) => placeOf(pictures.push(whole), name))
    .replace(MENTION, (whole, name: string) => {
      mentions[name] ??= whole
      return `@${name}`
    })
  return { text, pictures, mentions }
}

/** What is to be saved. A picture whose word was deleted is gone from it; one that stands there twice is there twice. */
export function written(text: string, { pictures, mentions }: Omit<Editable, 'text'>): string {
  const withPictures = text.replace(PLACE, (word, at: string) => pictures[Number(at) - 1] ?? word)
  // The longest first: one name can begin with another.
  return Object.keys(mentions).sort((a, b) => b.length - a.length).reduce((all, name) => (
    all.replace(new RegExp(`@${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!<!--)`, 'g'), () => mentions[name])
  ), withPictures)
}

/** Somebody as a comment speaks to them. `lark`: what Feishu calls them there. */
export type Mentioned = { name: string; lark: string; english?: string; email?: string }

/** Behind each `@name` in a comment, what makes Feishu take it for that person. */
export function withMentions(text: string, people: Mentioned[]): string {
  const mentions = Object.fromEntries(people.map(({ name, lark, english = name, email = '' }) => (
    // `-->` in a name would end the note in the middle.
    [name, `@${name}<!-- mention:${JSON.stringify({ id: `lark_user_id_${lark}`, cn_name: name, en_name: english, email, blockType: 'AT_USER_BLOCK' }).replaceAll('-->', '')} -->`]
  )))
  return written(text, { pictures: [], mentions })
}

/** Which lines are in one text and not in the other: enough to show what somebody else did to it meanwhile. */
export function linesOnlyIn(text: string, other: string): string {
  const others = new Set(other.split('\n').map((line) => line.trim()))
  return text.split('\n').filter((line) => line.trim() && !others.has(line.trim())).join('\n')
}

const QUOTE = '["\'`*“”]{0,3}'
/** What somebody signs in with: a name, so with a letter in it, or a phone number. */
const ACCOUNT = String.raw`(?<![\w.@+/-])${QUOTE}((?=[\w.@+-]{0,64}[A-Za-z]|1\d{10}(?!\d))[\w.@+-]{2,64})${QUOTE}`
const IN_PASSWORD = String.raw`[^\s/,;()"'\x60|\u0080-\uffff]`
/** Three digits or more: with fewer it is rather the name of a system or a device. Not the beginning of a path. */
const PASSWORD = String.raw`${QUOTE}((?=(?:[!-.:-~]*\d){3})${IN_PASSWORD}{6,64})(?!${IN_PASSWORD}|/)${QUOTE}`
const IS = String.raw`(?:是|为|[:：\s]){0,4}`
const CALLED_ACCOUNT = `(?:[账帐]号|账户|用户名)${IS}`
const PAIR = new RegExp(`(${CALLED_ACCOUNT})?${ACCOUNT}([ \\t]*[/／][ \\t]*)${PASSWORD}`, 'g')
const CALLED_SO = new RegExp(String.raw`${CALLED_ACCOUNT}${ACCOUNT}[\s,，、;；]{0,4}(?:密码|口令)(?!${IS}${QUOTE}\[REDACTED)${IS}${QUOTE}${IN_PASSWORD}{4,64}`, 'g')
const shapeOf = (word: string) => word.replace(/\d/g, '0')

/**
 * What looks like an account and its password side by side, word for word as it stands there: `test01 / Abc12345`. Only
 * for somebody to look at once more: what surely is a password, `host/clean.mjs` takes out. Two of a kind are no login,
 * like `E10001 / E10002`, or the numbers of two defects; nor is `fix/login500`, unless it is called an account.
 */
export function likeLogin(text: string): string[] {
  const pairs = [...text.matchAll(PAIR)].filter(([, called, account, slash, password]) => (called || slash !== '/') && shapeOf(account) !== shapeOf(password))
  return [...pairs, ...text.matchAll(CALLED_SO)].map(([whole]) => whole)
}
