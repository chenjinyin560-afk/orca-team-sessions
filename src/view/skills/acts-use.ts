/** A skill into one session alone, and the ways to where something lies. */
import type { Handing } from '../../hand-to-session'
import type { LocalServer, TeamSkill } from '../../skills/protocol'
import type { Base } from './acts-base'

export function createUseActs({ ask, tell, around }: Base) {
  /** It is put ready in the box of a session; this person looks and sends. */
  async function useOnce({ id, fingerprint, title }: TeamSkill): Promise<void> {
    const answer = await ask('skills.once', { id, fingerprint })
    if (!answer.ok) return tell('danger', `没有备好 ${title}：${answer.text}`)
    await around.handToSession(answer.value)
  }

  /** For a server that only this computer has: an agent makes a package of it, which others can have. */
  async function makePackage({ name, line }: LocalServer): Promise<void> {
    const handing: Handing = {
      about: `mcp package ${name}`, title: `让大家都能用 ${name}`, into: 'new',
      words: `我电脑上的 MCP 服务器${name} 只有我能用，现在是这样启动的：\n${line}\n\n把它做成同事也能装的包（npm 或 PyPI，看它是用什么写的），写死的路径改成参数，密钥从环境变量读。做好以后告诉我怎么发布、发布以后用哪条命令启动。发布之前先问我。`
    }
    await around.handToSession(handing)
  }

  async function showFolder(key: string, file?: string): Promise<void> {
    const answer = await ask('skills.showFolder', { key, ...(file && { file }) })
    if (!answer.ok) tell('warn', answer.text)
  }

  return { useOnce, makePackage, showFolder }
}
