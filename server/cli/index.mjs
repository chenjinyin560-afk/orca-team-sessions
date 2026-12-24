/**
 * `team` at the server: what an agent types on a computer behind SSH or in WSL is asked of the Orca of whoever that
 * computer belongs to. The server only hands it on, and keeps nothing of it. What an agent may ask for there, that Orca
 * decides (src/cli/asks.ts): nothing that sends or changes anything for others.
 */
import { Refusal } from '../http.mjs'

/** A comment or a page, and pictures of a defect that is to be made. */
const MOST = 16 * 1024 * 1024

/** What an Orca says that is not the one that was asked for (src/cli/index.ts). */
const OTHER = 'other_orca'

/** What a block is made of, `../blocks.mjs` says. @type {import('../blocks.mjs').Block} */
export const cli = {
  name: 'cli',
  // For what an agent wrote on a computer behind SSH or in WSL, once its person opens it: see host/cli/words-here.mjs.
  ownerCalls: ['cli.words', 'cli.forgetWords'],
  create: ({ live }) => ({
    routes: [['POST', '/api/cli/ask', { kind: 'host' }, async ({ user, body: { name, input, from, orca, isOnlyThere } }) => {
      if (typeof name !== 'string' || !Array.isArray(from?.sessions)) throw new Refusal(400, 'bad_input', 'name 不对')
      if (JSON.stringify(input ?? {}).length > MOST) throw new Refusal(413, 'too_large', '附件太大，没有放。从这台电脑上，一次带的文件加起来最多 11 MB：先压小，或者分几次放')
      const ask = (which) => live.call(`user:${user.id}`, 'cli.ask', { name, input: input ?? {}, from, hostId: user.hostId, ...(which && { orca: which }) })
      if (typeof orca !== 'string' || !orca) return { answer: await ask() }
      // Of several Orcas of one person, the one that connected this computer comes first; a draft is only in the one that it was put into.
      try {
        return { answer: await ask(orca) }
      } catch (error) {
        if (error.message !== OTHER) throw error
        if (isOnlyThere) throw new Refusal(503, 'offline', '放这份草稿的那台 Orca 现在没有连着')
        return { answer: await ask() }
      }
    }]]
  })
}
