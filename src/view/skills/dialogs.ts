/** The drawers about skills: installing one, or several, and a newer version. What will run on this computer stands in them and is looked at before the button does anything. */
import type { BeforeInstalling, How, InstalledNow, TeamServer, TeamSkill } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState, type Child } from '../lib/preact-htm.mjs'
import { Choice, Dialog, Tick } from '../parts/dialog'
import type { Own } from '../shell/page'
import { Field, Form } from '../ui/form'
import { Going, Hint, Problem } from '../ui/states'
import type { SkillsActs } from './acts'
import type { InstallAbout, ManyAbout, UpdateAbout, Went } from './acts-install'
import { Changes, FileList } from './files'
import { HowFields, isComplete } from './how'
import { HowItWent, ManyServer } from './server-dialogs'
import { isServer, sharedIn, type SkillsState } from './state'
import { isUsable, whose } from './words'

type Mine = Own<SkillsState, SkillsActs>
type Given = { app: App; own: Mine; about: unknown }

export const Cancel = ({ app, name = '取消' }: { app: App; name?: string }) => html`<button class="btn" onClick=${app.acts.closeDialog}>${name}</button>`
/** It is no longer in the team since the dialog was opened. */
export const NotThere = ({ app }: { app: App }) => html`<${Dialog} title="已经不在了" onClose=${app.acts.closeDialog} foot=${html`<button class="btn pri" onClick=${app.acts.closeDialog}>好了</button>`}>它下架了。<//>`

/**
 * What this person was shown is what they get. When it is another one meanwhile, `changed` says so, and nothing goes on
 * before they have looked at it as it is now.
 */
export function useShown<T extends TeamSkill | TeamServer>(one: T | undefined): { shown: T | undefined; changed: string; look: () => void } {
  const [shown, setShown] = useState(one)
  const changed = one && shown && one.fingerprint !== shown.fingerprint ? '它刚有了新的一版' : ''
  return { shown, changed, look: () => setShown(one) }
}
export const Changed = ({ changed, look }: { changed: string; look: () => void }): Child => changed && html`<${Hint} tone="warn" act=${html`<button class="btn sm" onClick=${look}>看现在的</button>`}><b>${changed}。</b>和你看着的不一样了。<//>`

/** That it was looked at holds for just the one that was on screen then: of another one nobody has seen anything yet. */
export function useSeen(fingerprint = ''): [boolean, (isSeen: boolean) => void] {
  const [seen, setSeen] = useState<string | null>(null)
  return [seen === fingerprint, (isSeen) => setSeen(isSeen ? fingerprint : null)]
}

/** Reads what has to be seen first, anew when it is another one, or the choice is: what was read for one never stands under another. */
function useLook(acts: SkillsActs, id: string, how: How, fingerprint = ''): { look: BeforeInstalling | null; trouble: string } {
  const of = JSON.stringify([id, fingerprint, how])
  const [state, setState] = useState<{ of: string; look: BeforeInstalling | null; trouble: string }>({ of: '', look: null, trouble: '' })
  useEffect(() => {
    let isStill = true
    if (!isComplete(how)) return
    const asked = how.where === 'once' ? { ...how, where: 'everywhere' as const } : how
    void acts.ask('skills.look', { id, how: asked }).then((answer) => { if (isStill) setState(answer.ok ? { of, look: answer.value, trouble: '' } : { of, look: null, trouble: answer.text }) })
    return () => { isStill = false }
  }, [of])
  return state.of === of ? state : { look: null, trouble: '' }
}

const seenOf = ({ clashes }: BeforeInstalling) => Object.fromEntries(clashes.map(({ place, clash }) => [place, clash.mark]))
const inTheWay = (look: BeforeInstalling | null) => look?.clashes.filter(({ clash }) => clash.state === 'other' || clash.state === 'changed') ?? []

export type Keeps = 'skip' | 'both' | 'replace'
/** Something of this name is there already. */
export function SameName({ name, folders, free, why = '', lost = [], keeps, onPick }: { name: string; folders?: string; free: string; /** Theirs cannot be replaced, and why. */ why?: string; lost?: string[]; keeps: Keeps; onPick: (keeps: Keeps) => void }) {
  return html`
    <${Field} label=${`你已经有一个叫 ${name} 的`}>
      ${folders && html`<div class="tiny muted mono anywhere">${folders}</div>`}
      <div role="radiogroup" aria-label=${`已经有一个叫 ${name} 的`}>
        <${Choice} on=${keeps === 'skip'} title="不装" about="留着你原来那份" onPick=${() => onPick('skip')} />
        <${Choice} on=${keeps === 'both'} title="两个都留" about=${free ? `团队的这份叫 ${free}` : '正在找一个空着的名字…'} onPick=${() => onPick('both')} />
        <${Choice} on=${keeps === 'replace'} title="换掉" about=${why ? `不能换掉：${why}` : `你那份存着，在它的 ⋯ 里能换回来${lost.length > 0 ? `。只是 ${lost.join('、')} 要重新填` : ''}`} disabled=${why !== ''} onPick=${() => onPick('replace')} />
      </div>
    <//>`
}

// ----- installing one -----

/** What runs on this computer once it is there, all of it to be read, and that it was. '' when nothing does. */
function whatRuns(one: TeamSkill, look: BeforeInstalling | null) {
  const files = look?.files.filter((file) => file.runs || (one.runsAtOnce && file.path === 'SKILL.md')) ?? []
  // What is more than words, and no program that anybody would know as one: all of it is there to be read.
  return look && !look.runs && files.length === 0 && !one.asksNothingFor ? null : { files: files.length > 0 ? files : look?.files ?? [] }
}

export function Install({ app, own, about }: Given) {
  const { id, how: first, from, isMoving = false } = about as InstallAbout
  const { state, acts } = own
  const { shown: one, changed, look: lookAgain } = useShown(sharedIn(state, id) as TeamSkill | undefined)
  const [how, setHow] = useState<How>(first)
  const [keeps, setKeeps] = useState<Keeps>('both')
  const [isSeen, setSeen] = useSeen(one?.fingerprint)
  /** What it is called when this person keeps both. */
  const [free, setFree] = useState('')
  const { look, trouble } = useLook(acts, id, how, one?.fingerprint)
  const isOnce = how.where === 'once'
  const clashes = isOnce || isMoving ? [] : inTheWay(look)
  const isClash = clashes.length > 0
  useEffect(() => {
    let isStill = true
    setFree('')
    if (isClash && one) void acts.freeName(id, one.name, how).then((name) => { if (isStill) setFree(name) })
    return () => { isStill = false }
  }, [id, isClash, JSON.stringify(how)])
  if (!one) return html`<${NotThere} app=${app} />`
  const blocked = isOnce || isMoving ? [] : look?.clashes.filter(({ clash }) => clash.state === 'blocked') ?? []
  const runs = isMoving ? null : whatRuns(one, look)
  const isSkipped = isClash && keeps === 'skip'
  const doing = state.doing[id]
  const cannot = !isComplete(how) || Boolean(doing) || (!isMoving && (!look || blocked.length > 0 || changed !== '' || (runs !== null && !isSeen) || (isClash && keeps === 'both' && !free)))
  const go = async () => {
    if (isSkipped) return app.acts.closeDialog()
    if (isMoving) return void (await acts.rearrange(one, how) && app.acts.closeDialog())
    if (isOnce) {
      app.acts.closeDialog()
      return acts.useOnce(one)
    }
    if (await acts.install(one, { how, ...(isClash && keeps === 'both' ? { as: free } : { ...(isClash && { replaces: true }), seen: look ? seenOf(look) : undefined }) })) app.acts.closeDialog()
  }
  const word = isSkipped ? '不装了' : isMoving ? '就这样' : isOnce ? '用这一次' : isClash && keeps === 'replace' ? '换掉并安装' : '安装'
  return html`
    <${Dialog} isDrawer title=${`${isMoving ? '改装法：' : '安装 '}${one.title}`} sub=${one.about || `${whose(one)}，第 ${one.version} 版`} onClose=${app.acts.closeDialog}
      foot=${html`<${Cancel} app=${app} name=${isMoving ? '取消' : '先不装'} /><button class="btn pri" disabled=${!isSkipped && cannot} onClick=${() => void go()}>${doing ?? word}</button>`}>
      <${Form}>
        ${!isMoving && html`<${Changed} changed=${changed} look=${lookAgain} />`}
        <${HowFields} own=${own} kind="skill" how=${how} onPick=${setHow} from=${from} isMoving=${isMoving} />
        ${!isMoving && trouble && html`<${Problem} what="现在装不了" why=${trouble} />`}
        ${blocked.map(({ place, name, clash }) => html`<${Problem} key=${place} what=${place === 'local' && blocked.length === 1 ? '这里装不了' : `${name} 上装不了`} why=${clash.why} />`)}
        ${isClash && html`<${SameName} name=${one.name} folders=${clashes.map(({ clash }) => clash.folders.join('、')).join('；')} free=${free} keeps=${keeps} onPick=${setKeeps} />`}
        ${!isOnce && !isMoving && look?.others.map(({ text }, nth) => html`<div key=${nth} class="small muted">${text}</div>`)}
        ${!isMoving && isComplete(how) && !look && !trouble && html`<${Going}>正在读里面的文件<//>`}
        ${look && runs && !isSkipped && html`
          <${Field} label="它会在你电脑上运行东西，先看一眼" about=${one.asksNothingFor && `用这些工具时不会问你：${one.asksNothingFor}`}>
            <${FileList} files=${runs.files} more=${acts.moreOf({ id })} />
            <${Tick} on=${isSeen} title="我看过了，知道它会运行这些" onChange=${setSeen} />
          <//>`}
      <//>
    <//>`
}

// ----- a newer version -----

export function Update({ app, own, about }: Given) {
  const { id, rest = [] } = about as UpdateAbout
  const { state, acts } = own
  const { shown: one, changed, look: lookAgain } = useShown(sharedIn(state, id) as TeamSkill | undefined)
  const isEdited = state.skills.value?.local.some((each) => each.id === id && (each.isEdited || each.state === 'edited')) ?? false
  const [isSeen, setSeen] = useSeen(one?.fingerprint)
  const { look, trouble } = useLook(acts, id, acts.howNow(), one?.fingerprint)
  if (!one) return html`<${NotThere} app=${app} />`
  /** Where the lines that differ are not all told, the whole file is there to be read. */
  const inFull = look?.files.filter(({ path }) => look.changes === null || look.changes.some((each) => each.path === path && each.isCut)) ?? []
  const isToBeSeen = Boolean(look?.runs)
  const doing = state.doing[id]
  const go = async () => { if (await acts.update(one, isEdited)) acts.lookAtNext(rest) }
  return html`
    <${Dialog} isDrawer title=${`${one.title} 有新版${rest.length > 0 ? `，后面还有 ${rest.length} 个` : ''}`} sub=${`${whose(one)} · ${look?.from ? `第 ${look.from} 版 → ` : ''}第 ${one.version} 版`} onClose=${app.acts.closeDialog}
      foot=${html`<button class="btn" onClick=${() => acts.lookAtNext(rest)}>先不换</button><button class="btn pri" disabled=${!look || Boolean(doing) || changed !== '' || (isToBeSeen && !isSeen)} onClick=${() => void go()}>${doing ?? '更新'}</button>`}>
      <${Form}>
        <${Changed} changed=${changed} look=${lookAgain} />
        ${trouble && html`<${Problem} what="现在更新不了" why=${trouble} />`}
        ${!look && !trouble && html`<${Going}>正在比和你这份差在哪<//>`}
        ${(look?.notes ?? []).filter(({ note }) => note).map(({ version, note }) => html`<div key=${version} class="skills-quote">“${note}”</div>`)}
        ${look?.changes && look.changes.length > 0 && html`<${Field} label="改了什么"><${Changes} changes=${look.changes} /><//>`}
        ${look?.changes?.length === 0 && html`<div class="small muted">和你这份一样。</div>`}
        ${look?.changes === null && html`<${Hint} tone="warn">读不到旧的那份，没法比出改了什么。新版里的文件都在下面。<//>`}
        ${look && inFull.length > 0 && html`<${Field} label=${look.changes ? '改得多的，看全文' : '里面的文件'}><${FileList} files=${inFull} more=${acts.moreOf({ id })} /><//>`}
        ${isEdited && html`<${Hint}>你改过这一份。更新以后它存着，在 ⋯ 里点“换回我原来的”就回来；不想换，点“先不换”。<//>`}
        ${isToBeSeen && html`<${Field} label=${look!.runs}><${Tick} on=${isSeen} title="改过的地方我看过了" onChange=${setSeen} /><//>`}
      <//>
    <//>`
}

// ----- several at once -----

export function Many({ app, own, about }: Given) {
  const { ids, done } = about as ManyAbout
  const { state, acts } = own
  const [how, setHow] = useState<How>(acts.howNow())
  /** How each is to go in, once it was looked at; one that is not here is not ready. */
  const [ready, setReady] = useState<Record<string, () => Promise<Went>>>({})
  const [isGoing, setGoing] = useState(false)
  /** Those that are there, and with which this person is not done yet: one is to be pasted, or needs a login. */
  const [open, setOpen] = useState<{ one: TeamServer; done: InstalledNow[] }[]>([])
  /** Those that went in from here: the list says so only a moment later. */
  const [isIn, setIn] = useState<string[]>([])
  const all = ids.map((id) => sharedIn(state, id)).filter((one) => one !== undefined && one.here === 'no' && !isIn.includes(one.id)) as (TeamSkill | TeamServer)[]
  const isReady = Object.keys(ready).filter((id) => all.some((one) => one.id === id))
  const hasServers = all.some(isServer)
  const go = async () => {
    setGoing(true)
    const [still, went] = [[...open], [] as string[]]
    for (const id of isReady) {
      const one = all.find((each) => each.id === id)
      const { isThere, done: put } = await ready[id]()
      if (!isThere) continue
      went.push(id)
      if (put && !isUsable(put)) still.push({ one: one as TeamServer, done: put })
    }
    setGoing(false)
    setIn((before) => [...before, ...went])
    setOpen(still)
    // Whatever did not work stands there with why, and can be tried again.
    if (still.length === 0 && went.length === all.length) app.acts.closeDialog()
  }
  const settle = (id: string) => (install: (() => Promise<Went>) | null) => setReady((now) => {
    const { [id]: _, ...others } = now
    return install ? { ...others, [id]: install } : others
  })
  return html`
    <${Dialog} isDrawer title=${all.length === 0 && open.length > 0 ? `加上了，${open.length} 个还差一步` : done.length + open.length > 0 ? `还有 ${all.length} 个要你看一下` : `${all.length} 个要你看一下`} sub=${done.length > 0 && `已经装好了：${done.join('、')}`} filled=${isReady.length > 0} onClose=${app.acts.closeDialog}
      foot=${html`<${Cancel} app=${app} name=${all.length === 0 ? '好了' : `跳过这 ${all.length - isReady.length} 个`} />${all.length > 0 && html`<button class="btn pri" disabled=${isReady.length === 0 || isGoing || !isComplete(how)} onClick=${() => void go()}>${isGoing ? '正在安装…' : `安装${isReady.length > 0 ? `这 ${isReady.length} 个` : ''}`}</button>`}`}>
      <${Form}>
        ${open.map(({ one, done: went }) => html`<${Field} key=${one.id} label=${one.title}><${HowItWent} own=${own} one=${one} done=${went} /><//>`)}
        ${all.length > 0 && html`<${HowFields} own=${own} kind=${hasServers ? 'mcp' : 'skill'} how=${how} onPick=${setHow} isMoving />`}
        ${all.map((one) => (isServer(one)
          ? html`<${ManyServer} key=${one.id} own=${own} one=${one} how=${how} onReady=${settle(one.id)} />`
          : html`<${ManySkill} key=${one.id} own=${own} one=${one} how=${how} onReady=${settle(one.id)} />`))}
      <//>
    <//>`
}

/** One of several: what will run, looked at in its place. */
function ManySkill({ own: { acts }, one, how, onReady }: { own: Mine; one: TeamSkill; how: How; onReady: (install: (() => Promise<Went>) | null) => void }) {
  const [isSeen, setSeen] = useSeen(one.fingerprint)
  const { look, trouble } = useLook(acts, one.id, how, one.fingerprint)
  const clashes = inTheWay(look)
  const why = trouble || look?.clashes.find(({ clash }) => clash.state === 'blocked')?.clash.why || ''
  useEffect(() => { onReady(isSeen && look && !why ? async () => ({ isThere: await acts.install(one, { how, ...(clashes.length > 0 && { replaces: true }), seen: seenOf(look) }) }) : null) }, [isSeen, look, why, one.fingerprint, JSON.stringify(how)])
  return html`
    <${Field} label=${one.title} about=${why || (look ? `${look.toSee || '看一眼里面的文件'}${clashes.length > 0 ? '，会换掉，你那份存到旁边' : ''}` : '正在读里面的文件…')} isWrong=${why !== ''}>
      ${look && html`<${FileList} files=${look.files.filter(({ runs, path }) => runs || path === 'SKILL.md')} more=${acts.moreOf({ id: one.id })} opens=${() => false} />`}
      ${!why && html`<${Tick} on=${isSeen} title="看过了，装上它" onChange=${setSeen} />`}
    <//>`
}
