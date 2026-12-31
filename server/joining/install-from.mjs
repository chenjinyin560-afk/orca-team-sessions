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

/**
 * The list of the same repository (`orca-catalog.json` on its branch main). What was installed from there, Orca keeps new by
 * itself; what was installed from an address stays as it is until somebody puts in the next one.
 */
const FROM_LIST = `orca://plugins/${new URL(REPOSITORY).pathname.split('/')[1]}.team-sessions?catalog=${encodeURIComponent(REPOSITORY)}`
/** Whoever runs the server can give another way: an `orca://plugins/…` link to a catalog, which Orca opens by itself, or the address of a page that says how; `off`: by the address, in Orca. */
const given = process.env.PLUGIN_LINK ?? ''
const isLink = /^(?:orca:\/\/plugins\/|https:\/\/)[^\s"'<>]+$/.test(given)
export const PLUGIN_LINK = given === 'off' ? '' : isLink ? given : FROM_LIST
/** It leads to the same plugin as the address: who gets nowhere with it can put that in. */
export const isOwnLink = PLUGIN_LINK === FROM_LIST
export const ADDRESS = addressOf(ownVersion())
/** `isLink`: to be opened; else it is an address to be put into Orca. */
export const INSTALL_FROM = { at: PLUGIN_LINK || ADDRESS, isLink: PLUGIN_LINK !== '' }
