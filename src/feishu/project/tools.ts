/**
 * What can be done with defects without the panel: for the command that agents have (`team defect …`), and for whatever else
 * in the worker needs it. They are the same functions that the panel's requests go to. Whatever is written here goes to
 * Feishu at once, in this person's name: that they have read it before is for whoever calls to see to. `Written` is what a
 * draft has to hold until then.
 */
import type { FileHere } from './attach'
import type { Creating } from './create'
import type { HandOver } from './hand-over'
import { linkIn } from './links'
import type { FeishuProject } from './project'
import type { Ask, Changeable, Changed, Choices, Comments, DefectPage, DefectRef, Draft, Filled, InFeishu, Made, Move, Moved, Moves, NewDefect, NoteSaved, Said } from './protocol'
import { ToolError } from './tool'
import { asksOf, movesOf } from './write'

/** Something that is to go to Feishu once this person has said yes. All of it is JSON. `files`: with their whole paths on this computer. */
export type Written =
  | { do: 'say'; ref: DefectRef; text: string; mentions: InFeishu[]; asIs?: boolean }
  | { do: 'move'; ref: DefectRef; from: string; move: Move; filled: Filled[] }
  /** `mark`: that of the note it is made from; when somebody changed it meanwhile, nothing is written and both are given back. */
  | { do: 'note'; ref: DefectRef; way: 'add' | 'edit'; text: string; mark: string; asIs?: boolean }
  | { do: 'attach'; ref: DefectRef; files: FileHere[]; text?: string }
  /** `from`: what this person saw; `to`: what it is to be afterwards, the ids of options or the keys of people. */
  | { do: 'change'; ref: DefectRef; what: Changeable; from: string[]; to: string[] }
  | { do: 'new'; about?: string; space: string; title: string; note: string; iteration: string; severity: string; fixer: InFeishu | null; filled: Filled[]; asIs?: boolean }

export type DefectTools = {
  /** By a link, by its whole number, or by the end of that, as people write it. More than one: it has to be said which. */
  find(typed: string): Promise<(DefectRef & { title: string })[]>
  /** All that stands on it: as fields, and as one text for an agent, with the pictures as `files` on this computer. */
  read(ref: DefectRef): Promise<{ page: DefectPage; comments: Comments; text: string; files: string[] }>
  /** Where it can go now, and what one of those asks for before. */
  moves(ref: DefectRef): Promise<Moves>
  asks(ref: DefectRef, move: Move): Promise<Ask[]>
  /** What a new one has in it to begin with, and what this space wants to know besides. */
  draft(what: NewDefect): Promise<Draft>
  /** How severe it is, how soon it is wanted, or who repairs it: what that is now, and what it can be. */
  choices(ref: DefectRef, what: Changeable): Promise<Choices>
  /** Puts files of this computer on a defect, also on one that was just made. Pictures go into one comment, with `text`; each other file brings one of its own. */
  attach(ref: DefectRef, files: FileHere[], text?: string): Promise<{ placed: string[] }>
  send(written: Written): Promise<Said | Moved | NoteSaved | Changed | Made | { placed: string[] }>
}

export function defectTools(project: FeishuProject, handOver: HandOver, creating: Creating): DefectTools {
  return {
    async find(typed) {
      const link = linkIn(typed)
      const digits = link?.number ?? typed.replace(/\D/g, '')
      if (!digits) return []
      const open = (await project.open()).flatMap(({ space, rows }) => rows.filter(({ number }) => (link ? number === digits : number.endsWith(digits))).map(({ number, title }) => ({ space: space.key, number, title })))
      if (open.length > 0) return open
      // One that is done, or of another iteration, is on no list: only its whole number leads there.
      if (digits.length < 7) return []
      const { chosen } = await project.spaces()
      const spaces = link ? [await project.findSpace(typed)] : chosen
      const found = await Promise.all(spaces.map(({ key }) => project.defect({ space: key, number: digits }).then(({ space, number, title }) => [{ space, number, title }], (error: ToolError) => {
        if (error.code === 'no_defect') return []
        throw error
      })))
      return found.flat()
    },
    async read(ref) {
      const [page, comments, { text, files }] = await Promise.all([project.defect(ref), project.comments(ref), handOver.whole(ref)])
      return { page, comments, text, files }
    },
    moves: (ref) => project.reading(() => movesOf(ref)),
    asks: async (ref, move) => project.reading(async () => asksOf(await project.form(ref), ref, move.to.key, move.id)),
    draft: (what) => creating.draft(what),
    choices: (ref, what) => project.choices(ref, what),
    attach: (ref, files, text = '') => project.attach(ref, files, text),
    async send(written) {
      switch (written.do) {
        case 'say': return project.say(written.ref, written)
        case 'move': return project.move(written.ref, written)
        case 'note': return project.saveNote(written.ref, written)
        case 'attach': return project.attach(written.ref, written.files, written.text ?? '')
        case 'change': return project.change(written.ref, written)
        case 'new': return creating.create(written)
      }
    }
  }
}
