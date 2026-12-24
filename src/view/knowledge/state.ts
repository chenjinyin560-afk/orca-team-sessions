/** What the page 知识 knows. All that lists and cards show is in `page`, which is read as a whole; the rest is read when it is looked at. */
import type { Standard } from '../../../host/knowledge/standard.mjs'
import type { Addition, AgentSetup, Coming, EntryDetail, Fields, KnowledgePage, ReadSession, RunLog, StandardPage, UsedEntry, Version } from '../../knowledge/protocol'
import type { Failure } from '../../protocol'
import { unread, type Read } from '../store'
import type { Changing } from './both-changed'

/** What was just done, and by what it is taken back. It goes by itself. */
export type Last = { text: string; undo: string | null }
/** The standard as somebody is writing it. `basedOn`: what they had before them. */
export type StandardDraft = { standard: Standard; additions: Addition[]; basedOn: number }

export type KnowledgeState = {
  page: Read<KnowledgePage>
  /** For administrators: what comes of publishing what is ticked. */
  coming: Read<Coming>
  entry: Read<EntryDetail> & { id: number }
  versions: Read<Version[]>
  standard: Read<StandardPage>
  reading: Read<ReadSession[]>
  /** For administrators: the agent on the server, and what it takes to connect one. */
  agent: Read<AgentSetup>
  /** What the agents did in one run, as far as it was read. */
  log: Read<RunLog> & { run: number }
  /** The entries that a session has read, by what the server calls the session. */
  used: Record<string, UsedEntry[]>
  find: string
  folded: string[]
  /** 记一条 is open, with what was typed there. */
  writing: Fields | null
  /** What is being changed: `entry 17` or `proposal 3`, and what was typed for it. `rev`: which writing of the entry was there when it began; `seal`: the same of what was found at night. */
  editing: (Changing & { key: string; rev: number; seal: string }) | null
  /** What was found at night, by its number: whether it goes out with the next press, where an administrator has said so. */
  ticked: Record<number, boolean>
  /**
   * Why is asked for something, under `key`: `entry 17` or `proposal 3` of what was turned down a moment ago; `out 17`, `return 3` or `doubt 3` of what is only done
   * once that is said. `name`: what it is about. `text`: what was typed; null while there are only the usual reasons to press.
   */
  asking: { key: string; name: string; text: string | null } | null
  draft: StandardDraft | null
  /** Whose standard is on screen: '' for all repositories. */
  standardOf: string
  /** The sessions that a changed standard is to be tried on. */
  picked: string[]
  /** What goes on now, each under its name; and under the same name why it did not work. */
  doing: string[]
  failed: Record<string, Failure>
  last: Last | null
}

export const initialKnowledge: KnowledgeState = {
  page: unread(), coming: unread(), entry: { ...unread(), id: 0 }, versions: unread(), standard: unread(), reading: unread(), agent: unread(), log: { ...unread(), run: 0 }, used: {},
  find: '', folded: [], writing: null, editing: null, ticked: {}, asking: null, draft: null, standardOf: '', picked: [], doing: [], failed: {}, last: null
}

/** What somebody has typed is there again after Orca was closed. */
export const KEPT: (keyof KnowledgeState & string)[] = ['writing', 'editing', 'ticked', 'draft', 'folded']
