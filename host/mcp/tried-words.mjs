/** How it went to try an MCP server, in words for people. The panel and the command `team mcp` say the same. */

/** @param {import('./try.mjs').Tried | { kind: 'checked' }} tried @returns {{ text: string, isGood: boolean }} */
export function triedWords(tried) {
  switch (tried.kind) {
    case 'works': return { text: `能做 ${tried.tools.length} 件事`, isGood: true }
    case 'checked': return { text: '能用', isGood: true }
    case 'login': return { text: '需要登录', isGood: true }
    case 'missing': return { text: `你的电脑上没有 ${tried.program}。${howToGet(tried.program)}`, isGood: false }
    case 'key': return { text: '密钥不对，对方说没有权限', isGood: false }
    case 'unreachable': return { text: `连不上${tried.said ? `（${tried.said}）` : ''}，可能要连 VPN`, isGood: false }
    case 'ended': return { text: `启动以后马上退出了${tried.said ? `。它最后说：${tried.said}` : ''}`, isGood: false }
    case 'unfit': return { text: '这条命令里有 Windows 会当成别的意思的符号，在这台电脑上用不了', isGood: false }
    case 'silent': return { text: '等了一分半钟，它没有回答', isGood: false }
    default: return { text: `没有走通${tried.said ? `：${tried.said}` : ''}`, isGood: false }
  }
}

/** Whether one may be put there although it does not work now: not with a key that is wrong, and not what cannot be started safely. @param {{ kind: string } | null} tried @param {boolean} anyway this person has said so */
export const mayBePut = (tried, anyway) => tried === null || ['works', 'login', 'checked'].includes(tried.kind) || (anyway && !['key', 'unfit'].includes(tried.kind))

function howToGet(program) {
  if (['npx', 'npm', 'node'].includes(program)) return '先装 Node.js（nodejs.org），再试一次'
  if (['uvx', 'uv'].includes(program)) return '先装 uv（docs.astral.sh/uv），再试一次'
  if (['docker', 'podman'].includes(program)) return '先装 Docker，打开它，再试一次'
  return '先装好它，再试一次'
}
