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
export const INSTALL_FROM = addressOf(ownVersion())

/**
 * Whom Orca asks one to trust when the plugin is installed from this address: the account that its repository belongs to
 * (`sourceInstallTrustPrompt` in Orca's source, 1.4.214). '' where the address does not say it by itself.
 */
export function accountIn(address) {
  if (!URL.canParse(address)) return ''
  const [account, repository, ...more] = new URL(address).pathname.split('/').filter(Boolean)
  return repository && more.length === 0 && /^[\w.-]+$/.test(account) ? account : ''
}
