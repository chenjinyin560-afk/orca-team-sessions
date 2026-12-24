/** How somebody comes back who was in the team on this computer before: what they can do by themselves first, then who can help them. */
import type { LastTeam } from '../../protocol'

/** One way, as a sentence. `copies`: words to pass on or a command to run, and the name of the button that copies them. */
export type WayBack = { text: string; copies?: { name: string; words: string } }

const RELOGIN = '设置和成员 → 成员'

/** As every shell takes it, also the two of Windows: people have names with spaces in them, too. '' where a sign in it means something else to one of them. */
const inShell = (name: string): string => (/^[\p{L}\p{N}_-]+$/u.test(name) ? name : /["$`\\%!^&|<>]/.test(name) || !name ? '' : `"${name}"`)

/** The easiest first. */
export function waysBack({ name, isAdmin, admins, others }: LastTeam): WayBack[] {
  const ask = `我是${name || '（你的名字）'}，团队会话登录不了了。请在“${RELOGIN}”里点我那一行的“管理”，选“重新登录码”，把生成的那一段发给我。`
  const whom = admins && admins.length > 0 ? `管理员 ${admins.slice(0, 3).join('、')}` : '管理员'
  const isAlone = isAdmin && admins?.length === 0
  return [
    ...(others.length > 0 ? [{ text: `在你另一台还登录着的电脑（${others.slice(0, 3).join('、')}）上，点“设置 → 我的电脑 → 添加电脑”，把那里给的一串贴到上面。` }] : []),
    isAlone
      ? { text: `你是唯一的管理员，没有别人能给你重新登录码：在团队服务器上运行这一行${inShell(name) ? '' : '（最后两个字换成你的名字）'}，把它给的码贴到上面。`, copies: { name: '复制命令', words: `docker exec team-sessions node server/relogin.mjs ${inShell(name) || '名字'}` } }
      : { text: `请${whom}给你“重新登录码”，把收到的贴到上面。`, copies: { name: '复制一句话发给管理员', words: ask } }
  ]
}

/** The address as people know it. */
export const placeOf = (server: string): string => server.replace(/^https?:\/\//i, '')
