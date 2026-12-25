/**
 * 开缺陷单: a new defect, from wherever somebody found that one is needed. The card comes filled in with what is known
 * and what is usual; this person reads it, changes it, and it is made in their name. Of one thing (`about`) there is one
 * defect: the team server remembers which, so that nobody makes it a second time, and whoever asked hears when it is done.
 */
import type { FeishuProject, Given } from './project'
import type { Ask, Draft, Filled, InFeishu, Made, NewDefect } from './protocol'
import { defectsIn, linkOfDefect, peopleCalled } from './read'
import type { Form } from './space'
import { ask, ToolError, write } from './tool'
import { askFor, hasPassword, valueFor, wordsIn } from './write'

/** How a tester writes one, so that whoever repairs it can see it for themselves. */
const EMPTY_NOTE = '**步骤**\n\n1. \n\n**预期**\n\n\n\n**实际**\n\n'
/** What most defects are, where a space wants to have that chosen. */
const LIKELY = [/^一般$/, /^中$/, /^(代码错误|功能问题|功能)$/]
/** So long after a try one looks whether it was made all the same. */
const JUST_NOW = 3 * 60_000

type Required = { field_key: string; field_name: string; is_required: number }

export class Creating {
  readonly #given: Given
  readonly #project: FeishuProject

  constructor(given: Given, project: FeishuProject) {
    this.#given = given
    this.#project = project
  }

  async draft({ about, title = '', note, space: wanted, iteration, fixer, severity }: NewDefect): Promise<Draft> {
    const [me, { iterations, spaces }, made] = await Promise.all([this.#project.signIn.me(), this.#project.iterations(), about ? this.made([about]) : []])
    const space = wanted ?? iterations.find(({ id }) => id === iteration)?.space ?? spaces[0]?.key
    if (!space) throw new ToolError('refused', '先选一个飞书项目的空间')
    const form = await this.#project.form({ space })
    const running = iterations.filter((one) => one.space === space && (!one.isDone || one.id === iteration))
    const [asks, found] = await Promise.all([this.#project.reading(() => required(form)), fixer && !fixer.key ? this.#project.reading(() => peopleCalled(space, [fixer.name])).catch(() => []) : []])
    const likely = form.severity?.options.find(({ name }) => name === (severity ?? '一般')) ?? form.severity?.options.find(({ name }) => LIKELY[0].test(name))
    // Whoever has something to do in one works on that now.
    const usual = running.find(({ id }) => id === iteration) ?? running.find(({ mine }) => mine > 0) ?? running[0]
    return {
      space, title, note: note ?? EMPTY_NOTE, iteration: usual?.id ?? '', iterations: running.map(({ id, name }) => ({ id, name })), severity: likely?.id ?? '', severities: form.severity?.options ?? [],
      fixer: fixer?.key ? { key: fixer.key, name: fixer.name } : found.length === 1 ? { key: found[0].key, name: found[0].name } : null,
      people: await this.#people(space, usual?.id), asks, made: made[0] ?? null, me: { key: me.key, name: me.name }
    }
  }

  /** Whoever has to do with the defects of the iteration: one of them it will be, mostly. */
  async #people(space: string, iteration: string | undefined): Promise<InFeishu[]> {
    if (!iteration) return []
    const { people } = await this.#project.defects({ space, iteration }).catch(() => ({ people: {} }))
    return Object.entries(people).map(([key, name]) => ({ key, name }))
  }

  async create({ about, space, title, note, iteration, severity, fixer, filled, asIs = false }: { about?: string; space: string; title: string; note: string; iteration: string; severity: string; fixer: InFeishu | null; filled: Filled[]; asIs?: boolean }): Promise<Made> {
    const [already] = about ? await this.made([about]) : []
    if (already) return already
    if (!asIs && hasPassword(`${title}\n${note}\n${wordsIn(filled)}`)) throw new ToolError('password', '里面像是有密码。单子上谁都看得到，去掉再开')
    const form = await this.#project.form({ space })
    const fields = [
      { key: 'template', value: form.fields.find(({ key }) => key === 'template')?.options[0]?.id ?? '' }, { key: 'name', value: title.trim() },
      { key: form.within.key, value: iteration }, ...(form.note ? [{ key: form.note.key, value: note.trim() }] : []), ...(form.severity ? [{ key: form.severity.key, value: severity }] : []),
      ...filled.filter(({ isRole }) => !isRole)
    ].filter(({ value }) => value)
    const owners = [...(fixer && form.fixer ? [{ role: form.fixer.id, owners: [fixer.key] }] : []), ...filled.filter(({ isRole, value }) => isRole && value).map(({ key, value }) => ({ role: key, owners: [value] }))]
    const begun = Date.now()
    const answer = await this.#project.writing(() => write(['workitem', 'create'], {
      project_key: space, work_item_type: form.defect.key,
      fields: [...fields.map((one) => ({ field_key: one.key, field_value: valueFor(form, one) })), ...(owners.length > 0 ? [{ field_key: 'role_owners', field_value: JSON.stringify(owners) }] : [])]
    })).catch((error: ToolError) => {
      if (error.code === 'unsure') return null
      throw error
    })
    // Nothing one can read came back: then it is looked for, before anybody makes it a second time.
    const number = numberIn(answer) ?? await this.#madeSince(form, iteration, title.trim(), begun)
    if (!number) throw new ToolError('unsure', '没等到飞书的回答，单子可能已经开好了。到飞书里看一眼，再决定要不要重开')
    this.#project.forgetLists()
    this.#given.tell('defects')
    return this.#remember({ about: about ?? '', space, number, title: title.trim(), link: linkOfDefect(form, number), iteration, waits: fixer ? [fixer] : [] })
  }

  async #madeSince(form: Form, iteration: string, title: string, begun: number): Promise<string | null> {
    const [me, { rows }] = await Promise.all([this.#project.signIn.me(), defectsIn(form, [iteration], begun - JUST_NOW)])
    return rows.find((row) => row.title === title && row.reporter.some(({ key }) => key === me.key))?.number ?? null
  }

  /** Without the team server it is made all the same, and only not remembered. */
  async #remember(one: { about: string; space: string; number: string; title: string; link: string; iteration: string; waits: InFeishu[] }): Promise<Made> {
    const { team, orca } = this.#given
    const made: Made = { ...one, state: '', stage: 'open', by: { id: team.status.me?.id ?? '', name: team.status.me?.name ?? '' }, at: Date.now() }
    if (one.about) await team.link.call('POST', '/api/feishu/project/made', one).catch((error: Error) => orca.log(`没有记下单子是为什么开的：${error.message}`))
    return made
  }

  async made(abouts: string[]): Promise<Made[]> {
    const { status, link } = this.#given.team
    if (abouts.length === 0 || !status.blocks?.includes('feishu')) return []
    const made: Made[] = await link.call('GET', `/api/feishu/project/made?${new URLSearchParams({ abouts: JSON.stringify(abouts) })}`)
    return Promise.all(made.map((one) => (one.isHidden ? this.#lookedAt(one) : one)))
  }

  /** The team server does not know that this person sees it. Feishu does, by their own login. */
  async #lookedAt(one: Made): Promise<Made> {
    const { isHidden, ...rest } = one
    return this.#project.defect(one).then(({ title, state, waits }) => ({ ...rest, title, state: state.name, waits }), () => one)
  }
}

/** What the space wants to know besides what the card asks for by itself. */
async function required(form: Form): Promise<Ask[]> {
  const fields = await ask(['workitem', 'meta-create-fields'], { 'project-key': form.space.key, 'work-item-type': form.defect.key }, (answer) => (Object.values(answer).find(Array.isArray) ?? []) as Required[])
  const known = ['name', 'template', form.within.key, form.note?.key, form.severity?.key]
  return fields.filter(({ field_key: key, is_required: is }) => is === 1 && !known.includes(key)).flatMap(({ field_key: key, field_name: name }) => (
    askFor(form, { field_key: key }, true).map((one) => ({ ...one, name: name || one.name, value: one.choices?.find((choice) => LIKELY.some((likely) => likely.test(choice.name)))?.id ?? '' }))
  ))
}

/** The number of what was made, wherever in the answer it stands. */
function numberIn(answer: unknown): string | null {
  if (typeof answer !== 'object' || answer === null) return null
  for (const [name, value] of Object.entries(answer)) {
    if (/^(work_item_id|workitem_id|id)$/.test(name) && /^\d{4,}$/.test(String(value))) return String(value)
    const inside = numberIn(value)
    if (inside) return inside
  }
  return null
}
