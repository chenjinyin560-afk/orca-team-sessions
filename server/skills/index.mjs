/**
 * The block `skills`: the skills and MCP servers of the team. Everybody sees all of them and has them on their computers
 * as they like. What there is, administrators alone decide: they put something in, bring out a new version, go back to an
 * older one, end one, and say what everybody is to have. Whoever else has something for the team suggests it, see
 * suggestions.mjs. That is decided here and nowhere else, whether the panel asks or the command `team`.
 *
 * The server only keeps and hands out. Nothing of a skill runs here, and nothing is put on a computer from here: each
 * computer fetches what its own person has pressed a button for, or what the team wants everybody to have and is words
 * alone (src/skills/needed.ts). The one thing that the server can have a computer do is to take away what was installed
 * from here, see `host/skills/install.mjs`.
 */
import { TEAM_HELPER } from '../../host/cli/helper-text.mjs'
import { lineOf } from '../../host/mcp/card.mjs'
import { packed } from '../../host/skills/package.mjs'
import { Refusal } from '../http.mjs'
import { unasked } from '../unasked.mjs'
import { createInstalls } from './installs.mjs'
import { createProposed } from './proposed.mjs'
import { createProvided } from './provided.mjs'
import { sharedFrom, SKILL_ROOM, wordIn, wordsFrom } from './rules.mjs'
import { SkillStore } from './store.mjs'
import { createSuggestions } from './suggestions.mjs'

/** What was begun for each store, so that another block finds what this one has for it whichever of them began first. @type {WeakMap<object, { proposed: ReturnType<typeof createProposed>, provided: ReturnType<typeof createProvided>, isOn: () => boolean }>} */
const begun = new WeakMap()
/** As with its routes, it is not there for another block either while this one is turned off. */
const begunIn = (store) => {
  const one = begun.get(store)
  return one?.isOn() ? one : undefined
}
/**
 * For the block that finds skills in sessions and in what was learned: where it proposes them, see proposed.mjs. To be
 * asked for when there is something to propose, and not before all blocks have begun.
 * @param {import('../store.mjs').Store} store
 */
export const proposedIn = (store) => begunIn(store)?.proposed
/** For whoever writes a skill that the team provides itself, see provided.mjs; to be asked for like the other. @param {import('../store.mjs').Store} store */
export const providedIn = (store) => begunIn(store)?.provided

const stoppedKey = (id) => `skills stopped ${id}`

/** What a person asks a computer of theirs that is reached over SSH or in WSL: see `host/skills/index.mjs`. */
const ownerCalls = ['about', 'clash', 'asksForGit', 'install', 'update', 'rearrange', 'takeAway', 'putBack', 'leave', 'lock', 'installServer', 'namesTaken', 'compareServer', 'renoteServer', 'takeAwayServer'].map((name) => `skills.${name}`)

/** @type {import('../blocks.mjs').Block} */
export const skills = { name: 'skills', ownerCalls, create: createSkills }

/** @param {import('../blocks.mjs').Needs} needs */
function createSkills({ store, live, tell, inbox, isOn, log }) {
  const skills = new SkillStore(store)
  const everybody = () => store.listUsers().map(({ id }) => id)
  /** Every Orca reads the list anew, and it and every other computer do what is to be done there. */
  const changed = () => {
    tell(everybody(), 'skills.changed')
    live.sendAll('host:', 'skills.changed', {})
  }
  const suggestions = createSuggestions({ skills, store, inbox, changed, publish })
  const provided = createProvided({ skills, publish, changed })
  begun.set(store, { proposed: createProposed({ skills, suggestions }), provided, isOn })
  const { settle, statesOf, noteInstall, noteUses, addTrouble, settleTrouble } = createInstalls({ skills, store, inbox, tell, changed, existing, visible })

  // It comes with this server: with other words in it, everybody gets a new version.
  unasked(log, () => provided.release({ key: TEAM_HELPER.name, ...TEAM_HELPER }))

  const block = { kind: 'app' }
  const admin = { ...block, admin: true }
  const routes = [
    ['GET', '/api/skills', block, ({ user }) => list(user)],
    ['PUT', '/api/skills', block, ({ user, body }) => share(user, body)],
    ['POST', '/api/skills/uses', block, ({ user, body }) => noteUses(user, body)],
    ['GET', '/api/skills/suggestions/:id', block, ({ user, params }) => suggestions.describe(user, params.id)],
    ['DELETE', '/api/skills/suggestions/:id', block, ({ user, params }) => suggestions.takeBack(user, params.id)],
    ['POST', '/api/skills/suggestions/:id/publish', admin, ({ user, params, body }) => suggestions.accept(user, params.id, body)],
    ['POST', '/api/skills/suggestions/:id/return', admin, ({ user, params, body }) => suggestions.giveBack(user, params.id, body.why)],
    ['POST', '/api/skills/troubles/:id/done', admin, ({ params }) => settleTrouble(params.id)],
    ['GET', '/api/skills/:id', block, ({ user, params }) => describe(user, [visible(user, params.id)])[0]],
    // A computer's own login is no more than that computer, and may be in other hands: it gets the files while its owner has it install just this version of just these.
    ['GET', '/api/skills/:id/files', {}, ({ user, params, query }) => {
      const wanted = Number(query.version) || undefined
      const isAsked = user.kind === 'app' || ['skills.install', 'skills.update'].some((method) => live.askedFor(`host:${user.hostId}`, method, ({ skill }) => skill?.id === params.id && skill.version === wanted))
      if (!isAsked) throw new Refusal(403, 'forbidden', '这个登录只能给电脑用')
      return filesFor(user, visible(user, params.id), wanted)
    }],
    ['POST', '/api/skills/states', {}, ({ user, body }) => statesOf(user, body)],
    ['GET', '/api/skills/:id/notes', block, ({ user, params, query }) => {
      const skill = visible(user, params.id)
      return skills.notesSince(skill.id, Number(query.since) || 0).filter(openTo(user, skill))
    }],
    ['GET', '/api/skills/:id/versions', block, ({ user, params }) => versionsOf(user, visible(user, params.id))],
    ['POST', '/api/skills/:id/back', admin, ({ user, params, body }) => goBack(user, params.id, body)],
    ['POST', '/api/skills/:id/needed', admin, ({ user, params, body }) => setNeeded(user, params.id, body.needed === true)],
    ['POST', '/api/skills/:id/stop', admin, ({ user, params, body }) => stop(user, params.id, body)],
    ['POST', '/api/skills/:id/again', admin, ({ user, params }) => shareAgain(user, params.id)],
    ['POST', '/api/skills/:id/installed', {}, ({ user, params, body }) => noteInstall(user, params.id, body)],
    ['POST', '/api/skills/:id/troubles', block, ({ user, params, body }) => addTrouble(user, params.id, body)]
  ]
  return { routes }

  // ----- what there is -----

  function existing(id) {
    const skill = skills.get(id)
    if (!skill) throw new Refusal(404, 'not_found', '已经不在了：它下架了')
    return skill
  }

  /** What is not shared any more is only there for those to whom this server gave it while it was, and for administrators. */
  function visible(user, id) {
    const skill = existing(id)
    if (skill.state !== 'shared' && !user.isAdmin && skills.handedTo(id, user.id).length === 0) throw new Refusal(404, 'not_found', '已经不在了：它下架了')
    return skill
  }

  /** `admins`: who decides. `waiting`: what an administrator has to decide about. `own`: what this person suggested, and what became of it. */
  function list(user) {
    const admins = store.listMembers().filter(({ isAdmin }) => isAdmin).map(({ id, name }) => ({ id, name }))
    return { isAdmin: user.isAdmin, admins, skills: describe(user, skills.listFor(user.id, user.isAdmin)), waiting: suggestions.waiting(user), own: suggestions.ofPerson(user) }
  }

  /** As this person gets to see them: who has each; and how it goes with it, for administrators and whoever it is from. */
  function describe(user, all) {
    const ids = all.map(({ id }) => id)
    const installs = Map.groupBy(skills.installsOf(ids), ({ id }) => id)
    const uses = skills.usesOf(ids)
    const theirs = all.filter(({ ownerId }) => user.isAdmin || ownerId === user.id).map(({ id }) => id)
    const troubles = Map.groupBy(skills.troublesOf(theirs), ({ skillId }) => skillId)
    const members = user.isAdmin ? store.listUsers() : []
    return all.map(({ key, ...skill }) => {
      const there = installs.get(skill.id) ?? []
      const users = new Map(there.filter(({ state }) => state === 'installed').map(({ userId, name }) => [userId, { id: userId, name }]))
      return {
        title: skill.name, ...skill, isTeams: key !== null, whyNotBack: key ? provided.whyNotBack(key) : '', mine: skill.ownerId === user.id, mineOn: there.filter(({ userId, state }) => userId === user.id && state === 'installed').map(({ computer, computerName }) => ({ computer, name: computerName })), users: [...users.values()], uses: uses.get(skill.id) ?? 0,
        ...(theirs.includes(skill.id) && { troubles: troubles.get(skill.id) ?? [] }),
        // Who does not have what everybody is to have.
        ...(user.isAdmin && skill.needed && { lacking: members.filter(({ id }) => !users.has(id)) }),
        // Which computers it was taken from, and which are still to come: for whoever took it back, and for them alone.
        ...(skill.state === 'withdrawn' && user.isAdmin && { taken: there.map(({ userId, name, computerName, state }) => ({ userId, name, computer: computerName, isDone: state === 'withdrawn' })) })
      }
    })
  }

  /** All versions of what is shared; of what is not any more, those that they were given before. */
  function openTo(user, { id, state }) {
    const handed = state === 'shared' || user.isAdmin ? null : skills.handedTo(id, user.id)
    return ({ version }) => handed === null || handed.includes(version)
  }

  /** That they have this one is noted here, and not taken from what they say. */
  function filesFor(user, skill, version = skill.version) {
    const found = skills.versionOf(skill.id, version)
    if (!found || !openTo(user, skill)({ version }) || skill.kind !== 'skill') throw new Refusal(404, 'not_found', '没有找到这一版')
    skills.noteHanded(skill.id, user.id, version)
    return { version, fingerprint: found.fingerprint, files: packed(skills.filesOf(skill.id, version)) }
  }

  /** `line`: what an MCP server started in that version. `says`: how it did, from whoever writes it. */
  function versionsOf(user, skill) {
    const { id, kind, key } = skill
    return skills.versionsOf(id).filter(openTo(user, skill)).map(({ fingerprint: _, ...one }) => ({ ...one, says: key ? provided.figuresOf(key, one.version) : '', ...(kind === 'mcp' && { line: lineOf(skills.versionOf(id, one.version).card) }) }))
  }

  // ----- what administrators decide -----

  /** Into the team by an administrator, before one by anybody else. */
  async function share(user, body) {
    const content = await sharedFrom(body)
    if (!user.isAdmin) return { ...suggestions.suggest(user, content, body.why), isPublished: false }
    return { ...publish(content, { byId: user.id, publisherId: user.id }), isPublished: true }
  }

  /** The same content is not there twice. @type {Parameters<typeof createSuggestions>[0]['publish']} */
  function publish(content, whose, suggested) {
    const same = skills.sameAs(content.kind, content.fingerprint)
    if (same && same.name !== content.name) throw new Refusal(409, 'already_there', `团队里已经有一样的：${same.name}`)
    const before = skills.named(content.kind, content.name)
    if (!before && skills.count() >= SKILL_ROOM.count) throw new Refusal(413, 'too_many', `团队里最多放 ${SKILL_ROOM.count} 个`)
    if (before?.fingerprint !== content.fingerprint && skills.bytes() + content.bytes > SKILL_ROOM.bytes) throw new Refusal(413, 'too_large', '团队的技能加起来超过了 4 GB，这个存不上去了')
    const published = suggested ? skills.publishSuggested(suggested.id, suggested.against, content, whose) : skills.publish(content, whose)
    if (!published) throw new Refusal(409, 'another_now', '你看的时候和现在不一样了：提的人不提了，或者别的管理员先处理了。再看一眼')
    // With a new version something was done about what people wrote of the one before.
    if (before && before.fingerprint !== content.fingerprint) settle(published.id)
    changed()
    return published
  }

  function goBack(user, id, { version: wanted }) {
    const { version, state, key } = existing(id)
    if (key && provided.whyNotBack(key)) throw new Refusal(409, 'goes_with', provided.whyNotBack(key))
    if (state !== 'shared') throw new Refusal(409, 'not_shared', '它已经不在团队里了')
    if (!Number.isInteger(wanted) || wanted < 1 || wanted >= version || !skills.versionOf(id, wanted)) throw new Refusal(400, 'bad_input', '没有这一版')
    const now = skills.goBack(id, wanted, user.id, `退回到第 ${wanted} 版的内容`)
    settle(id)
    changed()
    return { version: now }
  }

  function setNeeded(user, id, needed) {
    const skill = existing(id)
    if (skill.state !== 'shared') throw new Refusal(409, 'not_shared', '它已经不在团队里了')
    if (skill.key !== null) throw new Refusal(409, 'teams_own', '它是团队自带的，人人都有')
    if (skill.needed !== needed) skills.setNeeded(id, needed, user.id)
    changed()
  }

  /**
   * It is not in the team any more, and it is said why. Others keep what they have, and nothing new comes to them; with
   * `isAway` it is taken from their computers, by those computers: whoever is not there now does it when they are back.
   */
  function stop(user, id, { why: said, isAway }) {
    const { state, ownerId, kind, name, key } = existing(id)
    if (key !== null) throw new Refusal(409, 'teams_own', '它是团队自带的，不能下架。内容不对的话，退回以前的一版')
    const why = wordsFrom(said)
    if (!why) throw new Refusal(400, 'no_reason', '写一句为什么下架，写它的人和装着的人看得到')
    const wanted = isAway === true ? 'withdrawn' : 'stopped'
    if (state !== wanted && state !== 'withdrawn') {
      skills.setState(id, wanted, user.id, why)
      if (ownerId) inbox.put(ownerId, { key: stoppedKey(id), block: 'skills', kind: 'stopped', by: user.id, text: `下架了你写的${wordIn(kind)} ${name}`, quote: why, about: { skill: id }, isNews: true })
    }
    changed()
  }

  /** As it was before it was stopped: for whoever pressed that by mistake. What was taken from the computers comes only with a new version. */
  function shareAgain(user, id) {
    const { state } = existing(id)
    if (state === 'withdrawn') throw new Refusal(409, 'withdrawn', '下架的时候已经从大家的电脑上拿走了。改好以后发布新的一版')
    if (state === 'stopped') skills.setState(id, 'shared', user.id)
    inbox.done(stoppedKey(id))
    changed()
  }
}
