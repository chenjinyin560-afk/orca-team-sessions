/**
 * The drawers about MCP servers of the team: what is seen and filled in before one is started here, how that went, and a
 * newer version. What is typed as a key is in this drawer alone until it goes to where it is kept.
 */
import { mayBePut } from '../../../host/mcp/tried-words.mjs'
import type { Card, How, InstalledNow, Key, NameTaken, ServerChanges, TeamServer } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { copy } from '../parts/code'
import { Dialog, Tick } from '../parts/dialog'
import type { Own } from '../shell/page'
import { Field, Form } from '../ui/form'
import { Going, Hint, Problem } from '../ui/states'
import type { SkillsActs } from './acts'
import { TO_START } from './acts-base'
import type { InstallAbout, UpdateAbout, Went } from './acts-install'
import { Cancel, Changed, NotThere, SameName, useSeen, useShown, type Keeps } from './dialogs'
import { HowFields, isComplete } from './how'
import { sharedIn, type SkillsState } from './state'
import { addedWords, goesFurther, triedWords, whose } from './words'

type Mine = Own<SkillsState, SkillsActs>
type Given = { app: App; own: Mine; about: unknown }
const valueOf = (event: Event) => (event.target as HTMLInputElement).value
const isInCode = (how: How) => typeof how.where === 'object' && how.where.git === 'code'
const openWords = (card: Card) => Object.entries(card.given).map(([name, value]) => `${name}=${value}`).join('，')

/** Everything that would be started, or where it goes, as it is. */
export function WhatItDoes({ one: { card, line } }: { one: Pick<TeamServer, 'card' | 'line'> }) {
  return html`
    <div class="skills-words">${line}</div>
    ${openWords(card) && html`<div class="small muted anywhere">带着 ${openWords(card)}</div>`}
    ${card.inside && html`<div class="small muted">在公司网络里，或者连着 VPN 才通。</div>`}`
}

/** The fields for what everybody fills in themselves: dark, with where to get it under each. */
function Keys({ keys, owner, values, onChange, about }: { keys: Key[]; owner: string; values: Record<string, string>; onChange: (values: Record<string, string>) => void; about?: string }) {
  return html`
    ${keys.map(({ name, how }) => html`
      <${Field} key=${name} label=${name} about=${`${owner}：${how}`}>
        <input class="input" type="password" autocomplete="off" placeholder="粘贴你自己的" aria-label=${name} value=${values[name] ?? ''} onInput=${(event: Event) => onChange({ ...values, [name]: valueOf(event) })} />
      <//>`)}
    ${keys.length > 0 && about && html`<div class="small muted">${about}</div>`}`
}

/** What became of it, on each computer, and what this person has to do still. */
export function HowItWent({ own: { acts }, one, done }: { own: Mine; one: TeamServer; done: InstalledNow[] }) {
  const [isCopied, setCopied] = useState(false)
  const signIn = async (name: string) => {
    const key = (await acts.ask('skills.servers').then((answer) => (answer.ok ? answer.value.local : []))).find((each) => each.name === name && each.inOrca)?.key
    const answer = key ? await acts.ask('skills.signIn', { key }) : null
    if (answer?.ok) acts.openLink(answer.value.address)
    else acts.tell('warn', answer?.text ?? '到 Orca 的“设置 → MCP 服务器”里点它的“登录”')
  }
  const line = (isGood: boolean, words: string) => html`<div class="skills-line"><span class=${isGood ? 'okfg' : 'dangerfg'}>${isGood ? '✓' : '✗'}</span><span class="grow anywhere">${words}</span></div>`
  return html`
    ${done.map(({ place, computer, put, tried, name, text, note }) => html`
      <div key=${place}>
        ${done.length > 1 && html`<div class="small muted">${computer}</div>`}
        ${text && line(false, text)}
        ${note && line(false, note)}
        ${tried && line(triedWords(tried).isGood, tried.kind === 'works' ? `${one.card.type === 'command' ? '启动了' : '连上了'}，${triedWords(tried).text}` : triedWords(tried).text)}
        ${put?.way === 'orca' && line(true, `加进了 Orca 的 MCP 列表${name === one.name ? '' : `，叫 ${name}`}，Orca 里的 AI 都能用`)}
        ${put?.way === 'files' && line(true, `写进了 ${put.agents.join('、')} 自己的配置${name === one.name ? '' : `，叫 ${name}`}`)}
        ${put?.way === 'files' && put.skipped.map(({ agent, why }) => line(false, `${agent}：${why}`))}
        ${put?.way === 'once' && line(true, '在新开的终端里，这一个 Claude 有它')}
        ${put?.way === 'paste' && html`<${Hint} tone="warn" act=${html`<button class="btn sm" onClick=${() => setCopied(copy(put.text))}>${isCopied ? '已复制' : '复制'}</button>`}>这台电脑上的 Orca 还没有这样的列表。把这一段粘贴到 Orca 的“设置 → MCP 服务器 → 自定义服务器”，把尖括号里的换成你的密钥：<pre class="skills-words">${put.text}</pre><//>`}
        ${put && tried?.kind === 'login' && html`<${Hint} tone="warn" act=${html`<button class="btn sm" onClick=${() => void signIn(name)}>登录</button>`}>还要登录一次，用你自己的账号。<//>`}
      </div>`)}`
}

/** Their own is to be there again, and Orca has told nobody what was filled in for it. */
export function LostKeys({ app, about }: Given) {
  const { name, line, keys } = about as { name: string; line: string; keys: string[] }
  const [isCopied, setCopied] = useState(false)
  return html`
    <${Dialog} title=${`${name}：还差一步`} onClose=${app.acts.closeDialog} foot=${html`<button class="btn" onClick=${() => setCopied(copy(line))}>${isCopied ? '已复制' : '复制'}</button><button class="btn pri" onClick=${app.acts.closeDialog}>知道了</button>`}>
      <div>团队的已经拿掉了。你原来那个在 Orca 的列表里，填过的 ${keys.join('、')} 只有 Orca 知道，现在没有了。到 Orca 的“设置 → MCP 服务器 → 自定义服务器”照这样加上，再填一次：</div>
      <div class="skills-words mt8">${line}</div>
    <//>`
}

export function AddServer({ app, own, about }: Given) {
  const { id, how: first, from, isMoving = false } = about as InstallAbout
  const { state, acts } = own
  const { shown, changed, look } = useShown(sharedIn(state, id) as TeamServer | undefined)
  const [how, setHow] = useState<How>(first)
  const [values, setValues] = useState<Record<string, string>>({})
  const [isGoing, setGoing] = useState(false)
  const [text, setText] = useState('')
  const [clash, setClash] = useState<NameTaken | null>(null)
  const [keeps, setKeeps] = useState<Keeps>('both')
  /** It cannot be put there whatever this person says to it. */
  const [isFinal, setFinal] = useState(false)
  const [done, setDone] = useState<InstalledNow[] | null>(null)
  useEffect(() => {
    let isStill = true
    if (!isMoving && isComplete(how)) void acts.ask('skills.serverName', { id, how }).then((answer) => { if (isStill) setClash(answer.ok ? answer.value : null) })
    return () => { isStill = false }
  }, [id, JSON.stringify(how)])
  if (!shown) return html`<${NotThere} app=${app} />`
  const { card, owner } = shown
  const isOnlyNames = isInCode(how)
  const isLacking = !isOnlyNames && card.keys.some(({ name }) => !values[name]?.trim())
  const isSkipped = clash !== null && keeps === 'skip'
  const go = async (anyway = false) => {
    if (isSkipped) return app.acts.closeDialog()
    setGoing(true)
    setText('')
    const answer = await acts.ask('skills.installServer', { id, fingerprint: shown.fingerprint, values, how, ...(clash && (keeps === 'replace' ? { replaces: true } : { as: clash.free })), ...(anyway && { anyway }), ...(isMoving && { moves: true }) }, TO_START)
    setGoing(false)
    if (!answer.ok) return setText(answer.text)
    const [only] = answer.value
    if (answer.value.length === 1 && !only.put && only.tried) {
      setFinal(!mayBePut(only.tried, true))
      return setText(triedWords(only.tried).text)
    }
    setValues({})
    setDone(answer.value)
  }
  if (done) {
    const isThere = done.some(({ put }) => put)
    return html`
      <${Dialog} isDrawer title=${`${shown.title} ${addedWords(done)}`} onClose=${app.acts.closeDialog}
        foot=${isThere ? html`<button class="btn pri" onClick=${app.acts.closeDialog}>好了</button>` : html`<${Cancel} app=${app} name="算了" /><button class="btn pri" onClick=${() => setDone(null)}>再试一次</button>`}>
        <${Form}><div><${HowItWent} own=${own} one=${shown} done=${done} /></div>${isThere && html`<div class="small muted">新的对话马上有。开着的终端要重启，Cursor 要关掉重开。</div>`}<//>
      <//>`
  }
  const word = isSkipped ? '不装了' : isGoing ? '正在试…' : text ? '再试一下' : how.where === 'once' ? '用这一次' : isMoving ? '就这样，并试一下' : '添加并试一下'
  return html`
    <${Dialog} isDrawer title=${`${isMoving ? '改装法：' : '添加 '}${shown.title}`} sub=${shown.about || `${whose(shown)}，第 ${shown.version} 版`} filled=${Object.values(values).some(Boolean)} onClose=${app.acts.closeDialog}
      foot=${html`<${Cancel} app=${app} name=${isMoving ? '取消' : '先不加'} /><button class="btn pri" disabled=${!isSkipped && (isLacking || isGoing || changed !== '' || !isComplete(how))} onClick=${() => void go()}>${word}</button>`}>
      <${Form}>
        <${Changed} changed=${changed} look=${() => { setText(''); look() }} />
        <${Field} label=${card.type === 'command' ? '会启动这个程序' : '会连到这个地址'}><${WhatItDoes} one=${shown} /><//>
        ${card.tools !== null && html`<div class="small muted">它能做 ${card.tools} 件事：${card.toolNames.slice(0, 12).join('、')}${card.toolNames.length > 12 ? ' …' : ''}</div>`}
        <${HowFields} own=${own} kind="mcp" how=${how} onPick=${setHow} from=${from} isMoving=${isMoving} />
        ${clash && html`<${SameName} name=${clash.taken} free=${clash.free} why=${clash.why} lost=${clash.lost} keeps=${keeps} onPick=${setKeeps} />`}
        ${!isSkipped && html`<${Keys} keys=${card.keys} owner=${owner} values=${values} onChange=${(next: Record<string, string>) => { setValues(next); setText('') }}
          about=${isOnlyNames ? '写进项目的只有名字，这里可以不填，只用来试一下。你自己电脑上要设好同名的环境变量，它才用得了。' : goesFurther(how, state.choices.value) ? '存在你选的那台电脑上。送过去之前先加密，团队服务器读不出来。' : '只存在这台电脑上，不会发到团队服务器，别人也看不到。'} />`}
        ${isGoing && html`<${Going}>正在试：${card.type === 'command' ? '启动它，问它能做什么' : '连上去，问它能做什么'}<//>`}
        ${text && html`<${Problem} what="没通" why=${`${text}。${isFinal && card.keys.length > 0 ? '重新填一个再试。' : ''}`}>${!isFinal && html`<button class="btn sm" onClick=${() => void go(true)}>先加上，以后再试</button>`}<//>`}
      <//>
    <//>`
}

/** A newer version of one that is here: what is filled in stays, and only what is new is asked for. */
export function UpdateServer({ app, own: { state, acts }, about }: Given) {
  const { id, rest = [] } = about as UpdateAbout
  const one = useRef(sharedIn(state, id) as TeamServer | undefined).current
  const [changes, setChanges] = useState<ServerChanges | null>(null)
  const [isFinal, setFinal] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [text, setText] = useState('')
  const [isGoing, setGoing] = useState(false)
  useEffect(() => { void acts.ask('skills.serverChanges', { id }).then((answer) => (answer.ok ? setChanges(answer.value) : setText(answer.text))) }, [id])
  if (!one) return html`<${NotThere} app=${app} />`
  const go = async (anyway = false) => {
    setGoing(true)
    setText('')
    const answer = await acts.ask('skills.updateServer', { id, fingerprint: one.fingerprint, values, ...(anyway && { anyway }) }, TO_START)
    setGoing(false)
    if (!answer.ok) return setText(answer.text)
    const bad = answer.value.find(({ put }) => !put)
    if (bad) {
      setFinal(Boolean(bad.tried && !mayBePut(bad.tried, true)))
      return setText(bad.text ?? (bad.tried ? triedWords(bad.tried).text : '没有换上'))
    }
    acts.lookAtNext(rest)
    for (const { note } of answer.value) if (note) acts.tell('warn', `${note}。`)
    const tried = answer.value[0]?.tried
    acts.say(`${one.title} 换成新版了${tried ? `，试过，${triedWords(tried).text}` : ''}`)
  }
  // Two computers can have two older ones.
  const before = [...Map.groupBy(changes?.on ?? [], ({ before: line }) => line)].filter(([line]) => line !== one.line)
  const isOther = before.length > 0
  return html`
    <${Dialog} isDrawer title=${`${one.title} 有新版${rest.length > 0 ? `，后面还有 ${rest.length} 个` : ''}`} sub=${`${whose(one)} · ${changes ? `第 ${changes.from} 版 → ` : ''}第 ${one.version} 版`} onClose=${app.acts.closeDialog}
      foot=${html`<button class="btn" onClick=${() => acts.lookAtNext(rest)}>先不换</button><button class="btn pri" disabled=${!changes || isGoing || changes.newKeys.some(({ name }) => !values[name]?.trim())} onClick=${() => void go()}>${isGoing ? '正在试…' : '更新并试一下'}</button>`}>
      <${Form}>
        ${(changes?.notes ?? []).filter(({ note }) => note).map(({ version, note }) => html`<div key=${version} class="skills-quote">“${note}”</div>`)}
        <${Field} label=${`${one.card.type === 'command' ? '会启动的命令' : '会连到的地址'}${isOther ? '变了' : ''}`}>
          <div class="skills-words skills-diff">${before.map(([line, on]) => html`<div key=${line} class="minus">- ${line || '（现在没有，或者被改过了）'}${changes!.on.length > 1 ? `　${on.map(({ computer }) => computer).join('、')}` : ''}</div>`)}<div class=${isOther ? 'plus' : ''}>${isOther ? '+ ' : ''}${one.line}</div></div>
          ${openWords(one.card) && html`<div class="small muted anywhere">带着 ${openWords(one.card)}</div>`}
        <//>
        ${changes?.isElsewhere && changes.newKeys.length > 0 && html`<${Hint} tone="warn">${one.card.type === 'address' ? '地址变了' : '变的不只是版本：从哪里下载、带的参数或者设置和原来不一样'}，原来填的密钥不会带过去，要再填一次。<//>`}
        ${changes && (changes.newKeys.length > 0 ? html`<${Keys} keys=${changes.newKeys} owner=${one.owner} values=${values} onChange=${setValues} />` : one.card.keys.length > 0 && html`<div class="small muted">密钥不用重填。</div>`)}
        ${text && html`<${Problem} what="没通" why=${`${text}。`}>${changes && !isFinal && html`<button class="btn sm" onClick=${() => void go(true)}>先换上，以后再试</button>`}<//>`}
      <//>
    <//>`
}

/** One of several that are added at once: all that it starts is seen, and what it needs is filled in, in its place. */
export function ManyServer({ own: { acts }, one, how, onReady }: { own: Mine; one: TeamServer; how: How; onReady: (install: (() => Promise<Went>) | null) => void }) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [isSeen, setSeen] = useSeen(one.fingerprint)
  const [text, setText] = useState('')
  const [clash, setClash] = useState<NameTaken | null>(null)
  const [keeps, setKeeps] = useState<Keeps>('both')
  const isLacking = !isInCode(how) && one.card.keys.some(({ name }) => !values[name]?.trim())
  useEffect(() => {
    let isStill = true
    if (isComplete(how)) void acts.ask('skills.serverName', { id: one.id, how }).then((answer) => { if (isStill) setClash(answer.ok ? answer.value : null) })
    return () => { isStill = false }
  }, [one.id, JSON.stringify(how)])
  const isReady = isSeen && !isLacking && !(clash && keeps === 'skip')
  const install = async (): Promise<Went> => {
    const answer = await acts.ask('skills.installServer', { id: one.id, fingerprint: one.fingerprint, values, how, ...(clash && (keeps === 'replace' ? { replaces: true } : { as: clash.free })) }, TO_START)
    if (answer.ok && answer.value.some(({ put }) => put)) return { isThere: true, done: answer.value }
    const bad = answer.ok ? answer.value[0] : null
    setSeen(false)
    setText(answer.ok ? bad?.text ?? (bad?.tried ? triedWords(bad.tried).text : '没有加上') : answer.text)
    return { isThere: false }
  }
  useEffect(() => { onReady(isReady ? install : null) }, [isReady, keeps, clash?.free, one.fingerprint, JSON.stringify(values), JSON.stringify(how)])
  return html`
    <${Field} label=${one.title}>
      <${WhatItDoes} one=${one} />
      <${Keys} keys=${one.card.keys} owner=${one.owner} values=${values} onChange=${(next: Record<string, string>) => { setValues(next); setText('') }} />
      ${clash && html`<${SameName} name=${clash.taken} free=${clash.free} why=${clash.why} lost=${clash.lost} keeps=${keeps} onPick=${setKeeps} />`}
      ${text && html`<${Problem} what="没通" why=${text} />`}
      <${Tick} on=${isSeen} title=${one.card.type === 'command' ? '看过了，可以启动它' : '看过了，可以连到这个地址'} onChange=${setSeen} />
    <//>`
}
