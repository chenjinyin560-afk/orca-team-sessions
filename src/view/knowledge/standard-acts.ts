/** What is done on 标准, by which the agents go at night: anybody writes a section anew, or takes an older one again. */
import type { Heading } from '../../../host/knowledge/standard.mjs'
import type { StandardPage } from '../../knowledge/protocol'
import type { Needs } from '../shell/page'
import type { createDoing } from './doing'
import type { Reading } from './reading'
import type { KnowledgeState, Writing } from './state'

/** Of the one for all repositories, one of its headings; of what a repository adds, all of it. */
export type Section = { repository: string; section: Heading | null }
export const sectionKey = ({ repository, section }: Section): string => `standard ${section ?? ''} ${repository}`
export const textIn = ({ standard, additions }: StandardPage, { repository, section }: Section): string => (section ? standard[section] : additions.find((one) => one.repository === repository)?.text ?? '')
/** Whether somebody else has written there since. @param now what stands there now */
export const isTheirs = ({ was, ours }: Writing, now: string): boolean => now !== was && now !== ours

export function createStandardActs({ get, set }: Needs<KnowledgeState>, { readStandard, readHistory }: Pick<Reading, 'readStandard' | 'readHistory'>, { carryOut, without }: ReturnType<typeof createDoing>) {
  const nowIn = (one: Section): string => {
    const { value } = get().standard
    return value ? textIn(value, one) : ''
  }
  const dropWriting = (one: Section) => set(({ writing, failed }) => ({ writing: Object.fromEntries(Object.entries(writing).filter(([key]) => key !== sectionKey(one))), failed: without(failed, sectionKey(one)) }))
  const change = (one: Section, what: Partial<Writing>) => set(({ writing }) => {
    const open = writing[sectionKey(one)]
    return open ? { writing: { ...writing, [sectionKey(one)]: { ...open, ...what } } } : {}
  })
  const readAgain = ({ repository }: Pick<Section, 'repository'>) => Promise.all([readStandard(), readHistory(repository)])

  return {
    beginWriting: (one: Section) => set(({ writing }) => ({ writing: { ...writing, [sectionKey(one)]: { text: nowIn(one), was: nowIn(one) } } })),
    typeWriting: (one: Section, text: string) => change(one, { text }),
    dropWriting,
    async saveWriting(one: Section): Promise<void> {
      const written = get().writing[sectionKey(one)]
      if (!written) return
      const [text, was] = [written.text.trim(), written.was]
      change(one, { ours: text })
      const isSaved = await carryOut('standard', sectionKey(one), { do: 'saveStandard', ...one, text, was }) !== null
      // What they went on typing meanwhile stays open, beside what is saved by now.
      if (isSaved && get().writing[sectionKey(one)]?.text === written.text) dropWriting(one)
      else if (isSaved) change(one, { was: text, ours: was })
      // Also when it did not work: somebody else may have changed it meanwhile, and then this person sees what.
      await readAgain(one)
      change(one, { ours: undefined })
    },
    /** What somebody else has written there meanwhile was seen; what is written here takes its place. */
    overTheirs(one: Section): void {
      change(one, { was: nowIn(one) })
      set(({ failed }) => ({ failed: without(failed, sectionKey(one)) }))
    },
    standardBack: (repository: string, id: number) => carryOut('standard', `standard back ${id}`, { do: 'standardBack', repository, id }).then(() => readAgain({ repository }))
  }
}
