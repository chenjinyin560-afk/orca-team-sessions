/** What the page 知识 knows. All that lists and cards show is in `page`, which is read as a whole; the rest is read when it is looked at. */
import type { AgentSetup, Coming, EntryDetail, KnowledgePage, ReadSession, StandardHistory, StandardPage, Versions } from '../../knowledge/protocol'
import type { Failure } from '../../protocol'
import { unread, type Read } from '../store'
import type { Changing } from './both-changed'

/** The parts of the page. */
export type Half = 'all' | 'todo' | 'standard' | 'night'
/** What was just done, on which part of the page, and by what it is taken back; there until then. */
export type Last = { half: Half; text: string; undo: string | null; until: number }
/** A section of the standard as somebody is writing it. `was`: what stood there when they began, or when they last saw it. `ours`: while it is being saved, what else can stand there that nobody else has written. */
export type Writing = { text: string; was: string; ours?: string }

export type KnowledgeState = {
  page: Read<KnowledgePage>
  /** For administrators: what comes of publishing what is ticked. */
  coming: Read<Coming>
  entry: Read<EntryDetail> & { id: number }
  versions: Read<Versions>
  standard: Read<StandardPage>
  /** How the standard of one repository came to be; '' is the one for all. */
  history: Read<StandardHistory> & { repository: string }
  reading: Read<ReadSession[]>
  /** For administrators: the agent on the server, and what it takes to connect one. */
  agent: Read<AgentSetup>
  find: string
  /** What is being changed: `entry 17` or `proposal 3`, and what was typed for it. `rev`: which writing of the entry was there when it began; `seal`: the same of what was found at night. */
  editing: (Changing & { key: string; rev: number; seal: string }) | null
  /** What was found at night, by its number: whether it goes out with the next press, where an administrator has said so of what stood there, by its `seal`. */
  ticked: Record<number, { isOn: boolean; seal: string }>
  /** Each under the name of its section: see `sectionKey`. */
  writing: Record<string, Writing>
  /** The most that may be spent in a month, as an administrator is typing it; null while nobody is. */
  most: string | null
  /** How often it was kept. */
  timesKept: number
  /** What goes on now, each under its name; and under the same name why it did not work. */
  doing: string[]
  failed: Record<string, Failure>
  last: Last | null
}

export const initialKnowledge: KnowledgeState = {
  page: unread(), coming: unread(), entry: { ...unread(), id: 0 }, versions: unread(), standard: unread(), history: { ...unread(), repository: '' }, reading: unread(), agent: unread(),
  find: '', editing: null, ticked: {}, writing: {}, most: null, timesKept: 0, doing: [], failed: {}, last: null
}

/** What somebody has typed is there again after Orca was closed, and so is the way back from what they did. */
export const KEPT: (keyof KnowledgeState & string)[] = ['editing', 'ticked', 'writing', 'last']
