/**
 * What a terminal is given to go on with a session in the folder that it is about, for the shell that runs there. The
 * folder and the id come from files or from a server that others may have written, and nothing in them may get anything
 * else run: the folder is one word, the id is no option, and nothing is a key to a terminal.
 */
import { quoted } from '../host/connect-command.mjs'

/** `codexHome`: the data folder that Codex is to use, where the one that the terminal has would not do. */
export type Going = { folder: string; words: string[]; codexHome?: string }

export const isPlainId = (id: string) => /^\w[\w-]*$/.test(id)

/** A terminal takes these for keys, or for the end of the line. */
const isTypable = (words: string[]) => !words.some((word) => /[\p{Cc}\p{Zl}\p{Zp}]/u.test(word))

/**
 * For sh, bash, zsh and fish: Orca starts whichever of them this person logs in with.
 * @returns null when something in it cannot be typed, or is one word for some of these shells and not for others: fish
 *   reads a backslash within quotes
 */
export function lineForSh({ folder, words, codexHome }: Going): string | null {
  const all = [folder, ...words, ...(codexHome ? [codexHome] : [])]
  if (!isTypable(all) || all.some((word) => word.includes('\\'))) return null
  return `cd ${quoted(folder)} && ${codexHome ? `CODEX_HOME=${quoted(codexHome)} ` : ''}${words.map(quoted).join(' ')}`
}

/** For PowerShell, which ends a word at a typographic quote as well. A folder that is gone by then ends the line, and nothing starts. */
export function lineForPowerShell({ folder, words, codexHome }: Going): string | null {
  if (!isTypable([folder, ...words, codexHome ?? ''])) return null
  const one = (word: string) => `'${word.replace(/['\u2018-\u201b]/g, '$&$&')}'`
  const home = codexHome ? `$env:CODEX_HOME = ${one(codexHome)}; ` : ''
  return `Set-Location -LiteralPath ${one(folder)} -ErrorAction Stop; ${home}${words.map((word) => (/^[\w-]+$/.test(word) ? word : one(word))).join(' ')}`
}
