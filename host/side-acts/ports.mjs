/**
 * Which ports of its own computer a session speaks of: of these alone a colleague who may write there can open what is served
 * (`http://localhost:3000`). The team server and the computer of the session both look, each in the conversation as it has it.
 *
 * What a colleague wrote does not count, or whoever may write there could name any port and have it opened. What its owner wrote does,
 * and what the agent said, and what came of its steps: the server of a preview says itself where it is.
 */
import { signatureOf } from '../message.mjs'
import { commandIn } from './commands.mjs'

const ADDRESS = /(?<![\w.@-])(?:(https?):\/\/)?(?:localhost|127\.0\.0\.1)(?::(\d{1,5}))?(?![\w-]|\.\w)/gi
/** Where an address names no port. */
const USUAL = { http: 80, https: 443 }

/** What stands in every text that speaks of one, for whoever has to find these among many. */
export const HOSTS = ['localhost', '127.0.0.1']

export const isPort = (port) => Number.isInteger(port) && port > 0 && port < 65_536

/** @param {string} text @returns {number[]} */
export const portsInText = (text) => [...text.matchAll(ADDRESS)].flatMap(([, scheme, port]) => {
  const one = port ? Number(port) : USUAL[scheme?.toLowerCase()]
  return isPort(one) ? [one] : []
})

/** @param {{ kind: string, blocks: { t: string, text?: string }[] }} item @returns {number[]} */
export function portsIn({ kind, blocks }) {
  const texts = (blocks ?? []).filter(({ text }) => typeof text === 'string')
  const said = texts.filter(({ t }) => t === 'text')
  // A command goes without the name of whoever gave it (commands.mjs): it can be a colleague's as well.
  const isColleagues = kind === 'user' && said.some(({ text }) => signatureOf(text) || commandIn(text))
  return [...isColleagues ? [] : said, ...texts.filter(({ t }) => t === 'result')].flatMap(({ text }) => portsInText(text))
}
