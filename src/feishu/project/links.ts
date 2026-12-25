/** Links into Feishu Project: what they lead to, and how to write one. Also used by the panel, so nothing of Node's own is in here. */

const SITE = 'https://project.feishu.cn'
/** The word in the middle is one that each space makes up for its defects; only that of an iteration is the same everywhere. */
const LINK = /^https:\/\/project\.feishu\.cn\/([^/\s?#]+)(?:\/([^/\s?#]+)\/detail\/(\d+))?/
export const ITERATION = 'sprint'

/** What a link leads to. `space`: the word for it. null: it is no link into Feishu Project. */
export function linkIn(text: string): { space: string; kind?: string; number?: string } | null {
  const [, space, kind, number] = LINK.exec(text.trim()) ?? []
  return space ? { space: decodeURIComponent(space), ...(kind && { kind, number }) } : null
}

export const linkTo = (simple: string, kind: string, number: string): string => `${SITE}/${simple}/${kind}/detail/${number}`
export const linkToSpace = (simple: string): string => `${SITE}/${simple}`

/** A chat in Feishu; its own program opens at that. */
export const linkToChat = (chat: string): string => `https://applink.feishu.cn/client/chat/open?openChatId=${encodeURIComponent(chat)}`

/** A number where there is little room: all of them in a space begin alike. The whole of it is for whoever points at it. */
export const shortNumber = (number: string): string => (number.length > 6 ? `…${number.slice(-4)}` : `#${number}`)
