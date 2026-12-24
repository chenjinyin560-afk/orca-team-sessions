/**
 * What is asked for to join a team, and what somebody was sent to join with: one address that is the invitation itself
 * (`<server>/join#<code>`: no server is told what stands behind a `#`), or an address and a code in the words of parts/code.ts.
 */

export const [LINK_FIELD, SERVER_FIELD, NAME_FIELD] = ['收到的那一串', '服务器地址', '你的名字']
/** The one field for every kind of code; what is passed on with a code points to it by this name. */
export const CODE_FIELD = '邀请码或登录码'

/** Between the address and the code there may be a new line, or none where a field took it away. A code is called by what it is for. */
const PASSED_ON = new RegExp(`${SERVER_FIELD}[：:]\\s*(\\S+?)\\s*(?:邀请码|重新登录码|登录码)[：:]\\s*(\\S+)`, 'u')
/** Words may stand right before it, and after it. Whoever typed it may have left out how it begins. */
const [LINK, BARE_LINK] = [/(https?:\/\/[^\s/#]+(?:\/[^\s/#]+)*?)\/join#([\w-]{6,})/iu, /(?:^|\s)([\w.-]+(?::\d+)?)\/join#([\w-]{6,})/u]
/** As the server makes them, and what somebody else may have chosen for the first one. */
const CODE_ALONE = /^[\w-]{6,100}$/u

export const linkOf = ({ server, code }: { server: string; code: string }): string => `${server}/join#${code}`

/** The two of them in what was pasted; null where it is anything else. */
export function invitationIn(text: string): { server: string; code: string } | null {
  const found = PASSED_ON.exec(text) ?? LINK.exec(text) ?? BARE_LINK.exec(text)
  return found && { server: found[1], code: found[2] }
}

/** A code without the address that it is for: nobody but whoever pasted it can say which that is. */
export const codeAlone = (text: string): string | null => (CODE_ALONE.test(text.trim()) ? text.trim() : null)

/** `isApart`: the address and the code are asked for each by itself. `whose`: whose login the code gives, as the server says: they need to give no name. */
export type Filled = { server: string; name: string; code: string; whose?: { id: string; name: string } | null; isApart?: boolean }
export type Field = 'link' | 'server' | 'name' | 'code'

/** The fields that are empty still, in their order. */
export function missing({ server, name, code, whose = null, isApart = true }: Filled): { key: Field; label: string }[] {
  const [hasServer, hasCode] = [server.trim() !== '', code.trim() !== '']
  return [
    ...(isApart ? [!hasServer && { key: 'server', label: SERVER_FIELD }] : [!(hasServer && hasCode) && { key: 'link', label: LINK_FIELD }]),
    !name.trim() && !whose && { key: 'name', label: NAME_FIELD },
    isApart && !hasCode && { key: 'code', label: CODE_FIELD }
  ].filter((one) => one !== false) as { key: Field; label: string }[]
}
