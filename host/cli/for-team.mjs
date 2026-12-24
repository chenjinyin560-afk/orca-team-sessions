/**
 * What goes into the team's own store, of skills, MCP servers and knowledge, is published by administrators alone. Anybody
 * else hands it in to them. Which of the two it is, the server decides when it is sent; what is said before and after is
 * the same for all three, so it is here.
 */

/**
 * For a `card` (`part.mjs`).
 * @param {{ ask: import('./part.mjs').Given['ask'] }} needs
 * @param {string} what as it stands in a sentence: 技能「周报」
 * @returns {Promise<{ isAdmin: boolean, title: string, to: string, press: string, effects: string[] }>}
 */
export async function cardForTeam({ ask }, what) {
  const isAdmin = Boolean((await ask('team.status')).me?.isAdmin)
  return isAdmin ? { isAdmin, title: `发布${what}`, to: '全团队', press: '发布', effects: ['发布以后，全团队都能用'] }
    : { isAdmin, title: `把${what}提给管理员`, to: '团队的管理员', press: '提给管理员', effects: ['管理员看过、点了发布，大家才拿得到；退回的话会告诉你原因'] }
}

/** For the end of `send`. @param {boolean} isPublished what the server made of it, whatever was thought before @param {string} what */
export const saidForTeam = (isPublished, what) => (isPublished ? `${what}发布了，全团队都能用` : `${what}已提给管理员，等他发布`)
