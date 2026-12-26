/**
 * What this computer does when somebody goes on with a session here: as it is, in the files of its agent (written-copy.mjs), or
 * in a new one that reads the record of it (hand-off.mjs). The session itself is left alone, wherever it is.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { agentOf, CLAUDE, sourceIdOf } from './agents.mjs'
import { localize } from './clean.mjs'
import { gitState, hasCommit } from './files.mjs'
import { takenFrom } from './record-file.mjs'
import { handOff } from './hand-off.mjs'
import { writerFor } from './written-copy.mjs'

export class Takeovers {
  #link
  #hostId
  #ownHere
  #folders
  #ownIdOf

  /**
   * @param {{ link: import('./link.mjs').ServerLink, hostId: () => string | null, ownHere: import('./own-here.mjs').OwnHere, folders: () => import('./folders.mjs').Folders,
   *   ownIdOf: (sharedId: string) => string | null }} here
   *   `folders`: which repository a folder belongs to; those are others once it is known who this computer is for. `ownIdOf`: what
   *   a session that the server has is called on this computer; null for one of another
   */
  constructor({ link, hostId, ownHere, folders, ownIdOf }) {
    this.#link = link
    this.#hostId = hostId
    this.#ownHere = ownHere
    this.#folders = folders
    this.#ownIdOf = ownIdOf
  }

  /** One that the server has. */
  ofServers(sharedId, how) {
    return this.#copy(this.#fromServer(sharedId), how, undefined, this.#ownIdOf(sharedId))
  }

  /** One of this person's that is on no server: of this computer, or `given` by the one that it is on. `beforeWritten` hears what it is called from now on. */
  ofOwners({ sessionId, owner, given, ...how }, beforeWritten) {
    return this.#copy(given ? () => given : this.#fromHere({ sessionId, owner }), how, beforeWritten, given ? null : sessionId)
  }

  /** One of those for another computer to go on with. `everything`: see `OwnHere.handOut`. */
  handOut({ everything, ...which }) {
    return this.#fromHere(which)(undefined, { everything })
  }

  /**
   * The server hands out a session while this computer is asked to go on with it. `newId`: what it is called from now on;
   * whatever the rules say, that is its owner's alone. What an agent makes of a record has a name that only the agent
   * knows: that one is known by its prompt, see `recordIn`. `everything`: also what was said before it was compacted last, as
   * `earlier`; a server from before leaves that out.
   */
  #fromServer = (sharedId) => (newId, { everything = false } = {}) => this.#link.call('POST', `/api/sessions/${sharedId}/takeover`, { hostId: this.#hostId(), sourceId: newId, ...(everything && { everything }) })

  /** A session to be gone on with in a folder, and what is different there. */
  async #handedOut(handOut, newId, folder, how) {
    const { session, items, earlier = [] } = await handOut(newId, how)
    const git = await gitState(folder)
    const warnings = await codeWarnings(folder, { ...git, remote: await this.#folders().repositoryOf(folder) }, session)
    return { session, items, earlier, branch: git.branch, warnings }
  }

  /** Of one that is on no server. */
  #fromHere = ({ sessionId, owner }) => (_newId, how) => this.#ownHere.handOut(sessionId, owner, this.#folders(), how)

  /** Writes it into the files of this agent, to be resumed in this folder. `beforeWritten` hears what the copy will be called. */
  async #writeCopy(handOut, cwd, agent, beforeWritten = async () => {}) {
    requireFolder(cwd)
    const write = writerFor(agent)
    if (!write) throw new Error('这台电脑上没有找到 Claude Code')
    const sessionId = randomUUID()
    const newId = sourceIdOf(agent, sessionId)
    const { session, items, branch, warnings } = await this.#handedOut(handOut, newId, cwd)
    await beforeWritten(newId)
    await write(items, { sessionId, cwd, branch, version: session.version, title: takenFrom(session.owner, session.title), note: takeoverNote(session, warnings) })
    return { sessionId, warnings }
  }

  #copy(handOut, { cwd, record }, beforeWritten, ownId) {
    const agent = agentOf(record?.asItIs)
    if (writerFor(agent)) return this.#writeCopy(handOut, record.folder, agent, beforeWritten)
    return record ? this.#leaveRecord(handOut, record, beforeWritten, ownId) : this.#writeCopy(handOut, cwd, CLAUDE, beforeWritten)
  }

  /** Leaves it as a file, to be gone on with in `folder`; `how`, `beforeWritten`: see `handOff`. `ownId`: what it is called on this computer, if it is on it; then its pictures are here, too. */
  async #leaveRecord(handOut, { folder, ...how }, beforeWritten, ownId) {
    requireFolder(folder)
    const { session, warnings, ...said } = await this.#handedOut(handOut, randomUUID(), folder, { everything: true })
    const [items, earlier] = [said.items, said.earlier].map((some) => localize(some, { projectRoot: folder, home: homedir() }))
    const pictures = ownId ? await this.#ownHere.pictures(ownId) : new Map()
    return { ...await handOff({ items, earlier, pictures }, { ...how, session, warnings }, beforeWritten), warnings }
  }
}

function requireFolder(folder) {
  if (!existsSync(folder)) throw new Error(`这台电脑上没有文件夹 ${folder}`)
}

/** All that differs between the code the conversation is about and the code in this folder. In another repository, nothing else is worth saying. */
async function codeWarnings(cwd, git, session) {
  if (session.remote && git.remote !== session.remote) return [`这个文件夹不是同一个代码仓库（原来是 ${session.remote}）`]
  const lacking = (await hasCommit(cwd, session.commit)) ? [] : [`这里还没有原来的提交 ${session.commit.slice(0, 8)}，先拉一下代码`]
  const elsewhere = session.branch && git.branch !== session.branch ? [`原来在分支 ${session.branch}${git.branch && `，这里是 ${git.branch}`}`] : []
  return [...lacking, ...elsewhere]
}

function takeoverNote(session, warnings) {
  const lines = [
    `（这个会话接自 ${session.owner}。从这里开始，电脑、账号和文件夹都换了，之前读过的文件可能和这里不一样，改代码前先看一下 git 状态和文件内容。）`,
    ...warnings.map((warning) => `注意：${warning}`)
  ]
  return lines.join('\n')
}
