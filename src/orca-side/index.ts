/**
 * Colleagues' sessions on the left of this person's own Orca. host/orca-side answers that Orca as a remote machine does, on this
 * computer alone (127.0.0.1); here it is begun and ended, and Orca is told of it, by Orca's own command and nothing else:
 * `orca environment add` once this person asked for it, `orca environment rm` when they take it away. What Orca writes down is
 * never touched. Whoever takes the machine away in Orca itself has taken it away: it is not put there again. Of a plugin that is
 * turned off or uninstalled, caretaker.ts takes it away.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { isToken, newKeys, openMachine, personFor } from '../../host/orca-side/index.mjs'
import { wentWrong } from '../../host/reports/why.mjs'
import { askOrca } from '../orca-command'
import { Vault } from '../vault'
import { changing, reading } from '../worker/answers'
import type { Telling, WorkerPage } from '../worker/pages'
import type { Parts } from '../worker/parts'
import { takeNote, watchOver } from './caretaker'
import { hasList, InOrca } from './in-orca'
import type { OrcaSide } from './protocol'

/** In the key store: whoever has it can read what is shared with this person, for as long as this runs. */
const KEY = 'orca-side'
/** What this person took off the left, one by one. */
const HIDDEN = 'orca-side.hidden'
/** They said no to it once: closed the line that offers it, or turned it off. */
const DECLINED = 'orca-side.declined'
/** The plugin that ran until now lets go of its port within so many tries, one each second. */
const TRIES = 5

/** How often it is looked whether Orca has a session open; and after so long it is told once more, as it may have been told before it was ready. */
const [LOOKS, ONCE_MORE] = [200, 5_000]

/** Tests have their own. */
export const COMMAND = { askOrca, watchOver, hasList, comesWithin: 60_000, opensWithin: 30_000 }

/** `whose`: the member of the team who asked for it. `next`: the login that this Orca is to come with from now on; until it does, `token` is good as well. */
type Kept = { whose: string; token: string; next?: string; publicKey: string; secretKey: string; port: number; environmentId: string }
type Machine = Awaited<ReturnType<typeof openMachine>>
type Hidden = NonNullable<Parameters<typeof personFor>[0]['hidden']>
type Seen = ReturnType<typeof personFor>
type Trouble = Pick<OrcaSide, 'why' | 'isLeftover'>

const NOT_COMING = 'Orca 还没有来连。重新打开一次 Orca 就会出来。'
const stillThere = (why: string): Trouble => ({ why: `Orca 里那台“团队会话”还没去掉，里面已经没有东西了：${why}`, isLeftover: true })
/** `own` can be none at all, and nothing is the same as that. */
const isSame = (said: string, own: string | undefined) => isToken(own) && isToken(said) && said.length === own!.length && timingSafeEqual(Buffer.from(said), Buffer.from(own!))

class LeftSide {
  readonly #parts: Parts & Telling
  readonly #vault: Vault
  readonly #orca: InOrca
  #machine: Machine | null = null
  #person: Seen | null = null
  /** Of the machine that is there now. */
  #kept: Kept | null = null
  #runtimeId = ''
  #isAdding = false
  /** An Orca that had no remote machine before takes up to half a minute for that: see `beginsList` in in-orca.ts. */
  #isComing = false
  /** It took longer than an Orca takes for that. */
  #isLate = false
  /** It was seen to that Orca has a list of machines, or that was tried. */
  #hasList = false
  #late: NodeJS.Timeout | undefined
  #trouble: Trouble | null = null
  /** The `why` that this person closed. It is news again once it was well in between. */
  #read = ''
  #isOver = false
  /** Raised as it ends: what is still being opened then is not wanted any more. */
  #era = 0
  /** Counts the sessions that Orca was to go to: only the last one is still wanted. */
  #wanted = 0
  /** One after the other: on, off, a login that ends. */
  #turn: Promise<unknown> = Promise.resolve()

  constructor(parts: Parts & Telling) {
    this.#parts = parts
    this.#vault = new Vault(parts.orca)
    this.#orca = new InOrca(parts.orca.storage, (...words) => COMMAND.askOrca(...words))
  }

  async #state(): Promise<OrcaSide> {
    const now = await this.#isNow()
    return now.why && now.why === this.#read ? { ...now, isRead: true } : now
  }

  async #isNow(): Promise<OrcaSide> {
    if (this.#machine) return this.#isComing ? { state: 'coming', ...(this.#isLate && { why: NOT_COMING }) } : { state: 'on' }
    if (this.#trouble) return { state: 'trouble', ...this.#trouble }
    return { state: 'off', ...(await this.#parts.orca.storage.get(DECLINED) === true && { isDeclined: true }) }
  }

  /** Orca stays connected for as long as it has the machine; without a connection, this person may have taken it away there. */
  shown(): Promise<OrcaSide> {
    return this.#inTurn(async () => {
      await this.#dropIfGone()
      // Orca has just started: it is on its way.
      if (!this.#machine && !this.#trouble && await this.#vault.read<Kept>(KEY)) return { state: 'on' }
      return this.#state()
    })
  }

  async #dropIfGone(): Promise<void> {
    if (this.#machine && !this.#machine.isUsed() && !await this.#orca.has(this.#kept!.environmentId)) await this.#remove()
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const mine = this.#turn.then(work)
    this.#turn = mine.catch(() => {})
    return mine
  }

  /** Orca starts, or this person is signed in again: what was there before is there again, and what was to be gone is gone. */
  goOn(): Promise<void> {
    return this.#inTurn(async () => {
      if (this.#machine || this.#isOver) return
      const kept = await this.#vault.read<Kept>(KEY)
      const why = await this.#orca.clear(kept?.environmentId).then(() => '', (error: Error) => error.message)
      if (why && !kept) {
        this.#trouble = stillThere(why)
        return this.#parts.tell()
      }
      const { me } = this.#parts.team.status
      if (!kept || !me) return
      await (kept.whose === me.id && isToken(kept.token) ? this.#comesBack(kept) : this.#remove())
      this.#parts.tell()
    }).catch((error: Error) => {
      const why = `左边的团队会话没有起来：${error.message}`
      this.#trouble = { why }
      wentWrong(this.#parts.orca.log, '左边的团队会话没有起来', error)
      this.#parts.tell()
    }).then(() => this.#beginsList())
  }

  /** Whoever has the plugin will press on a colleague's session, often right after they joined: so this is not left until then, as Orca takes its half a minute from now on. */
  #beginsList(): Promise<void> {
    return this.#inTurn(async () => {
      if (this.#hasList || this.#machine || this.#isOver) return
      this.#hasList = true
      if (!COMMAND.hasList()) await this.#orca.beginsList()
    }).catch((error: Error) => wentWrong(this.#parts.orca.log, '没能先备好 Orca 的远程电脑名单，第一次点同事的会话会等得久一些', error))
  }

  async #comesBack(kept: Kept): Promise<void> {
    const isOnlyAway = takeNote() === kept.environmentId
    // Asked while it is opened, as Orca is on its way already. If it does not say, it is asked again when the panel is there: see `shown`.
    let isThere = this.#orca.has(kept.environmentId).catch(() => true)
    try {
      await this.#open(kept)
    } catch (error) {
      if ((error as { code?: string }).code !== 'EADDRINUSE') throw error
      isThere = this.#orca.has(kept.environmentId)
      if (await isThere) return await this.#add() // another program has its port for good, and Orca looks for it nowhere else
    }
    if (await isThere) return
    await this.#end()
    await (isOnlyAway ? this.#add() : this.#vault.forget(KEY))
  }

  show(): Promise<OrcaSide> {
    return this.#inTurn(async () => {
      await this.#dropIfGone()
      if (!this.#machine) await this.#add()
      this.#parts.tell() // the panel can be open in another window as well
      return this.#state()
    })
  }

  /**
   * Orca goes to a session of a colleague's. Where nothing stands on the left yet, all of it is put there first; one that this person took off is there
   * again. @param id what the server calls it @returns false: another one is wanted by now. In time it is there, or it fails and says why
   */
  open(id: string): Promise<boolean> {
    const mine = ++this.#wanted
    const isWanted = () => mine === this.#wanted && !this.#isOver
    return Promise.race([this.#opens(id, isWanted), sleep(COMMAND.opensWithin, false, { ref: false }).then((isThere) => {
      if (!isWanted()) return isThere
      this.#wanted++
      throw new Error(this.#machine?.isUsed() ? 'Orca 没有切到它那里' : NOT_COMING)
    })])
  }

  async #opens(id: string, isWanted: () => boolean): Promise<boolean> {
    await this.show()
    const [machine, person] = [this.#machine, this.#person]
    if (!machine || !person) throw new Error('同事的会话没有放到 Orca 左边')
    const session = await person.names.bring(id)
    if (!session) throw new Error('它现在没有共享给你')
    for (let [told, since] = [0, 0]; isWanted(); await sleep(LOOKS)) {
      if (told < 2 && Date.now() - since >= ONCE_MORE && machine.brings(person, session.id)) [told, since] = [told + 1, Date.now()]
      if (told > 0 && machine.isOpen(person, session.id)) return true
    }
    return false
  }

  /** This person has gone somewhere else: Orca is not to go to what they wanted before. */
  staysThere(): boolean {
    this.#wanted++
    return true
  }

  /** Nobody gets in any more, and whoever is in is put out: at once, whatever is under way. What Orca has is taken away in its turn. */
  leaves(): Promise<OrcaSide> {
    void this.#end()
    return this.takeAway()
  }

  read(why: string): Promise<OrcaSide> {
    this.#read = why
    this.#parts.tell()
    return this.#state()
  }

  async declines(): Promise<OrcaSide> {
    await this.#parts.orca.storage.set(DECLINED, true).catch((error: Error) => wentWrong(this.#parts.orca.log, '没能记下“在 Orca 左边显示”不用再问', error))
    return this.takeAway()
  }

  takeAway(): Promise<OrcaSide> {
    return this.#inTurn(async () => {
      try {
        await this.#remove()
      } catch (error) {
        this.#trouble = stillThere((error as Error).message)
        throw error
      } finally {
        await this.#parts.orca.storage.delete(HIDDEN).catch(() => {})
        this.#parts.tell()
      }
      return this.#state()
    })
  }

  /** A machine that Orca did not know until now; one from before is gone with this. */
  async #add(): Promise<void> {
    const { me } = this.#parts.team.status
    if (this.#isOver || !me) return
    await this.#remove()
    const { publicKey, secretKey } = newKeys()
    await this.#open({ whose: me.id, token: randomBytes(32).toString('hex'), publicKey: publicKey.toString('base64'), secretKey: secretKey.toString('base64'), port: 0, environmentId: '' })
    if (!this.#machine) return // the plugin has ended meanwhile
    this.#isAdding = this.#isComing = true
    this.#late = setTimeout(() => { this.#isLate = true; this.#parts.tell() }, COMMAND.comesWithin)
    this.#late.unref()
    try {
      await this.#orca.add({ code: this.#machine.codeFor(this.#kept!.token), address: this.#machine.address }, async (id) => {
        if (!this.#machine) throw new Error('左边的团队会话已经停了。')
        Object.assign(this.#kept!, { environmentId: id, port: this.#machine.port })
        await this.#keeps()
      })
    } catch (error) {
      await this.#end()
      await this.#vault.forget(KEY)
      throw error
    } finally {
      this.#isAdding = false
    }
  }

  /** First nobody gets in any more, whatever Orca does then: this can be somebody who has just left the team. */
  async #remove(): Promise<void> {
    await this.#end()
    const kept = await this.#vault.read<Kept>(KEY)
    if (kept) await this.#orca.owes(kept.environmentId)
    await this.#vault.forget(KEY)
    await this.#orca.clear()
    this.#isWell()
  }

  hear(event: { type: string; data?: object }): void {
    this.#person?.hear(event)
  }

  /** Somebody is there first, and has the list and Orca's version a moment later: an Orca that starts comes at once, and finds nobody only to try again after ever longer waits, up to half a minute. */
  async #open(kept: Kept): Promise<void> {
    const { orca, team } = this.#parts
    const era = this.#era
    const hidden = (await orca.storage.get(HIDDEN).catch(() => null) ?? {}) as Hidden
    if (era !== this.#era || this.#isOver || !team.status.me) return // it has ended meanwhile, or whoever asked for it has left
    // It hears what the server says from now on: that can be newer than the list that is being read.
    const person = this.#person = personFor({ link: team.link, me: team.status.me, hidden, keep: (now) => void orca.storage.set(HIDDEN, now).catch(() => {}) })
    const version = this.#reads(person)
    version.catch(() => {}) // looked at below
    try {
      const machine = await opened({
        port: kept.port, version, keys: { publicKey: Buffer.from(kept.publicKey, 'base64'), secretKey: Buffer.from(kept.secretKey, 'base64') },
        personOf: (said) => (isSame(said, kept.token) || this.#comesWithNext(kept, said) ? person : null),
        trades: (token, next) => this.#trades(kept, token, next), onDrawn: () => this.#isDrawn(), log: orca.log
      })
      if (era !== this.#era) return await machine.close()
      this.#machine = machine
      this.#kept = kept
      await version
      if (era === this.#era) this.#isWell()
    } catch (error) {
      if (era === this.#era) await this.#end()
      throw error
    }
  }

  /** What an Orca waits for that is let in. Without a list the left would be empty for as long as the server is away: it is read again until it is there. */
  async #reads(person: Seen): Promise<string> {
    const list = person.read().catch(() => person.readSoon())
    const { version, runtimeId } = await thisOrca()
    this.#runtimeId = runtimeId
    await list
    return version
  }

  #isWell(): void {
    this.#trouble = null
    this.#read = ''
  }

  #isDrawn(): void {
    if (!this.#isComing) return
    this.#waitsNoMore()
    this.#parts.tell()
  }

  #waitsNoMore(): void {
    clearTimeout(this.#late)
    this.#isComing = this.#isLate = false
  }

  /** The login in the code stood in a command, where others who use this computer can have seen it: the Orca that was given it has another one ready. */
  #trades(kept: Kept, token: string, next: string): boolean {
    if (!this.#isAdding || kept.next || !isSame(token, kept.token)) return false
    kept.next = next
    return true
  }
  #comesWithNext(kept: Kept, said: string): boolean {
    if (!isSame(said, kept.next)) return false
    const { token } = kept
    Object.assign(kept, { token: said, next: undefined })
    this.#machine?.forgets(token)
    if (kept.environmentId) void this.#keeps().catch((error: Error) => wentWrong(this.#parts.orca.log, '没能记下左边的登录', error))
    return true
  }
  #keeps = () => this.#vault.save(KEY, this.#kept!)

  async #end(): Promise<void> {
    this.#era++
    this.#person?.stop()
    this.#person = null
    const machine = this.#machine
    this.#machine = null
    this.#kept = null
    this.#waitsNoMore()
    await machine?.close()
  }

  /** The plugin ends: with Orca, for a new version of it, or for good. Which of them it is it is not told. */
  stop(): void {
    this.#isOver = true
    const log = this.#parts.orca.log
    try {
      if (this.#kept?.environmentId) COMMAND.watchOver({ environmentId: this.#kept.environmentId, runtimeId: this.#runtimeId }, log)
    } catch (error) {
      wentWrong(log, '左边的团队会话没有人照看', error)
    }
    void this.#end()
  }
}

async function opened(about: Parameters<typeof openMachine>[0]): Promise<Machine> {
  for (let n = 1; ; n++) {
    try {
      return await openMachine(about)
    } catch (error) {
      if ((error as { code?: string }).code !== 'EADDRINUSE' || n === TRIES) throw error
      await sleep(1000)
    }
  }
}

/** Of a remote machine that says no version, or an older one, Orca says that it needs an update. */
async function thisOrca(): Promise<{ version: string; runtimeId: string }> {
  const { runtime } = await COMMAND.askOrca<{ runtime?: { appVersion?: string; runtimeId?: string } }>('status')
  return { version: runtime?.appVersion ?? '0.0.0', runtimeId: runtime?.runtimeId ?? '' }
}

let side: LeftSide | null = null

export const orcaSide: WorkerPage = {
  name: 'orca-side',
  answer(parts) {
    const { orca: { panels }, team } = parts
    const now = side = new LeftSide(parts)
    panels.handle('orca-side.shown', reading(() => now.shown()))
    panels.handle('orca-side.show', changing(() => now.show()))
    panels.handle('orca-side.open', changing(({ id }) => now.open(String(id))))
    panels.handle('orca-side.stay', changing(() => now.staysThere()))
    panels.handle('orca-side.read', reading(({ why }) => now.read(String(why))))
    panels.handle('orca-side.takeAway', changing(() => now.declines()))
    team.whenTold((event) => {
      // Also while the server is away: Orca would say of a machine that is not there that it cannot be reached.
      if (event.type === 'connected' || event.type === 'disconnected') void now.goOn()
      now.hear(event)
    })
    team.whenLoginEnds(() => now.leaves().then(() => {}, (error: Error) => wentWrong(parts.orca.log, '退出以后，Orca 里那台“团队会话”还没去掉', error)))
    void now.goOn() // also with nobody signed in: something can still be to be taken away
  },
  stop() {
    side?.stop()
  }
}
