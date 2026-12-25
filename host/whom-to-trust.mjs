/**
 * What Orca asks when a plugin is installed from an address, for whoever has never heard of the account that it names. Three
 * of three who were new stopped there (12-25): so it is said whose account that is, and that it stands in the address. The page of an
 * invitation (`server/joining/page.mjs`) says it, and what an administrator sends along (`src/view/parts/code.ts`).
 */

/**
 * What those who were new asked most before they turned it on (12-25): what it gets to read, and who gets that. It stands before
 * them once, on the page and in what is sent with it. Not that nothing leaves this computer: between two of one's own it goes over the server.
 */
export const WHAT_IT_READS = '它要读这台电脑上的会话，才能列给你自己看；你不点共享，同事看不到，服务器上也不存。'

/**
 * Whom Orca names there: the account that the repository belongs to (`sourceInstallTrustPrompt` in Orca's source).
 * '' where the address does not say it by itself.
 * @param {string} address
 */
export function accountIn(address) {
  if (!URL.canParse(address)) return ''
  const [account, repository, ...more] = new URL(address).pathname.split('/').filter(Boolean)
  return repository && more.length === 0 && /^[\w.-]+$/.test(account) ? account : ''
}

/**
 * To stand under the address. What Orca adds of the repository it writes of every plugin from an address, and the button is called as in that window of Orca's.
 * @param {string} address @param {(name: string) => string} [marked] how the name stands out where this is shown
 */
export function asksToTrust(address, marked = (name) => name) {
  const account = accountIn(address)
  return account
    ? `Orca 会问你信不信任 ${marked(account)}：这是做这个插件的人的账号。和上面地址里的名字一样，就点“安装”。它还会写“Orca 尚未检查此仓库”，凡是贴地址装的插件都这样写。`
    : 'Orca 问你信不信任它，确认：它会写出插件的地址，和上面的一样，就是对的。'
}

/**
 * How whoever invites somebody begins, in words of their own: they are trusted, and a page is not.
 * @param {string} address '' where whose account it is, is said elsewhere, or cannot be told
 */
export function fromColleague(address) {
  const account = accountIn(address)
  return `我们团队在用的插件，${account && `账号 ${account} 是做插件的人的，`}我也装了。`
}
