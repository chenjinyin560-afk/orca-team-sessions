/**
 * Where people install the plugin from. Orca takes the newest release from an address without a version, and that is an
 * older one while this server is a beta: whoever followed the page then had a plugin without most of what is here. So a
 * beta names its own version, and a release none.
 */
import { readFileSync } from 'node:fs'

/** `repository` in orca-plugin.json, which is not where the server runs. */
const REPOSITORY = 'https://github.com/chenjinyin560-afk/orca-team-sessions'

export const addressOf = (version) => (version.includes('-beta') ? `${REPOSITORY}#v${version}` : REPOSITORY)

/** '' in an image that was made without the file. */
function ownVersion() {
  try {
    return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version ?? ''
  } catch {
    return ''
  }
}

/** Whoever runs the server can give another way: an `orca://plugins/…` link to a catalog, which Orca opens by itself, or the address of a page that says how. */
export const PLUGIN_LINK = /^(?:orca:\/\/plugins\/|https:\/\/)[^\s"'<>]+$/.test(process.env.PLUGIN_LINK ?? '') ? process.env.PLUGIN_LINK : ''
export const ADDRESS = addressOf(ownVersion())
/** `isLink`: to be opened; else it is an address to be put into Orca. */
export const INSTALL_FROM = { at: PLUGIN_LINK || ADDRESS, isLink: PLUGIN_LINK !== '' }
