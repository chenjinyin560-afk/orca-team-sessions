/**
 * Pictures and files in a conversation, as an Orca knows them: by a path in which there is a folder of this name (`isAgentSessionAttachmentStorePath` in
 * src/shared/agent-session/agent-session-attachments.ts of its source). It asks for what lies there with that path alone, so the
 * session stands in it. What was given to a session lies on its owner's computer, and its path there stands in the message, for the agent.
 */
import { pictureWords } from '../pictures.mjs'

const STORE = 'agent-session-attachments'
/** What this Orca is told of one: the session, then what it is there. */
const PATH = new RegExp(`^/team/([\\w-]+)/${STORE}/([^/]+)/`)
const SAID = /^said-([\w-]+)-(\d+)$/
/** What `messageOf` wrote for a picture, with the path as it stands in a conversation: that its owner's home folder is `~` there. */
const GIVEN = new RegExp(`\\n?［图片：[^］\\n]*[\\\\/]${STORE}[\\\\/]([0-9a-f-]{36})[\\\\/]([^\\\\/］\\n]+)］`, 'g')

/** A page that the agent has put into the chat, where an Orca opens it by a path. */
const PAGES = /^\/team\/([\w-]+)\/visuals\/([^/]+\.\w+)$/
export const pathOfPage = (sessionId, file) => `/team/${sessionId}/visuals/${file}`
/** @returns {{ sessionId: string, page: string } | null} */
export function pageAt(path) {
  const [, sessionId, page] = PAGES.exec(path) ?? []
  return page ? { sessionId, page } : null
}

/** One that somebody put into the conversation at its owner's: which item, and which of the pictures in that. */
export const pathOfSaid = (sessionId, itemId, nth) => `/team/${sessionId}/${STORE}/said-${Buffer.from(itemId).toString('base64url')}-${nth}/picture.png`

/**
 * A file that an agent names by its whole path. An Orca looks for such a one in the project alone, so it is given a path by which it asks here, and its owner's computer
 * decides what is given of that: what is in the project, and what the agent made for this very chat. Of that Orca keeps some beside all projects
 * (`chat-scratch/` and a name made of the chat's own), and the agents some in a folder that is called after the session.
 */
const SAID_AT = /^scratch-([\w-]+)$/
const OF_CHAT = /[\\/](?:chat-scratch[\\/][0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[\\/]/
/** Its end, a line in it, and the title of a link. */
const TO_END = '(?=(?:[#?][^()<>\\s]*)?>?(?:\\s+"[^"]*")?\\))'
const WHOLE = '(?:~|/?[A-Za-z]:|/(?!team/))[^()<>#?\\n]*?'
const TO_WHOLE = new RegExp(`(\\]\\(<?)(?:file://)?(${WHOLE})${TO_END}`, 'g')
const PICTURES = /\.(?:png|jpe?g|gif|webp|svg|bmp|avif)$/i
/** Whether it says all of the way, and that as its owner's computer takes it: an address has a `/` before the letter of a disk. @returns {string | null} */
export const wholePath = (said) => (/^(?:~[\\/]|[A-Za-z]:[\\/]|\/)/.test(said) ? said.replace(/^\/(?=[A-Za-z]:[\\/])/, '') : null)
export const isOfChat = (said) => OF_CHAT.test(said)
/** An Orca finds it by this: the path as it was said, and what it is called. */
export const pathOfSaidAt = (sessionId, said) => `/team/${sessionId}/${STORE}/scratch-${Buffer.from(said).toString('base64url')}/${said.split(/[\\/]/).at(-1)}`

/** @returns {{ sessionId?: string, scratch?: string, uploadId?: string, picture?: { item: string, nth: number } } | null} `scratch`: a file by the path as the agent said it. `sessionId`: where the path says it. The one that its owner's computer gave has only the id in it */
export function whatIsAt(path) {
  const [, sessionId, name = new RegExp(`[\\\\/]${STORE}[\\\\/]([^\\\\/]+)[\\\\/]`).exec(path)?.[1]] = PATH.exec(path) ?? []
  if (!name) return null
  const [said, scratch] = [SAID.exec(name), SAID_AT.exec(name)]
  if (scratch) {
    // A page in it names what lies beside it by where that is from there.
    const [at, rest] = [Buffer.from(scratch[1], 'base64url').toString(), PATH.test(path) ? path.replace(PATH, '') : '']
    const [, folder, own] = /^(.*[\\/])?([^\\/]*)$/.exec(at)
    return { ...(sessionId && { sessionId }), scratch: !rest || rest === own ? at : `${folder}${rest}` }
  }
  return { ...(sessionId && { sessionId }), ...(said ? { picture: { item: Buffer.from(said[1], 'base64url').toString(), nth: Number(said[2]) } } : { uploadId: name }) }
}

/** The words of a message, and the pictures that were given with it, each where Orca draws one. @returns {object[]} blocks */
export function blocksOf(sessionId, text) {
  const pictures = [...text.matchAll(GIVEN)].map(([, id, name]) => ({ type: 'image-ref', path: `/team/${sessionId}/${STORE}/${id}/${name}` }))
  const words = pictures.length > 0 ? text.replace(GIVEN, '') : text
  return [...(words !== '' || pictures.length === 0 ? [{ type: 'text', text: words }] : []), ...pictures]
}

/** An agent can name a file by an address, `file:///home/li/web/a.ts`. Once nobody's folders are named in it, that is `file://~/web/a.ts`, where an Orca looks for a computer called `~`. */
const ADDRESS = /file:\/\/\/?(?=[~.][\\/])/gi
/** Where a link leads that is to something given to the session. */
const TO_GIVEN = new RegExp(`(\\]\\(<?)[^()<>\\s]*[\\\\/]${STORE}[\\\\/]([0-9a-f-]{36})[\\\\/]([^\\\\/()<>\\s]+)(?=>?\\))`, 'g')
/** What an agent said, with its links to files as an Orca can follow them; `areSeen`: the pictures and files that were given to the session are shown here. */
export function linkedIn(sessionId, text, areSeen) {
  const words = text.replace(ADDRESS, '')
  if (!areSeen) return words
  return words.replace(TO_GIVEN, (_, before, id, name) => `${before}/team/${sessionId}/${STORE}/${id}/${name}`).replace(TO_WHOLE, (all, before, said) => {
    const at = wholePath(said)
    // Of what is in the project Orca knows the file by itself; a picture it draws only by such a path.
    return at && (isOfChat(at) || PICTURES.test(at)) ? `${before}${pathOfSaidAt(sessionId, at)}` : all
  })
}

/** What an Orca sends, as one text for the agent: it reads a picture by its path. @param {{ type: string, text?: string, path?: string }[]} blocks @returns {string | null} null: something is in it that did not come here first */
export function messageOf(blocks) {
  const pictures = blocks.filter(({ type }) => type !== 'text')
  if (pictures.some(({ path }) => !path || !whatIsAt(path))) return null
  return [...blocks.filter(({ type }) => type === 'text').map(({ text }) => text), ...pictures.map(({ path }) => pictureWords(path))].join('\n')
}
