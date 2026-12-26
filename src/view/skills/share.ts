/**
 * The drawers in which somebody hands in what is theirs: a skill, once it was looked through on this computer, and the card
 * on which an MCP server is shared, without a single key.
 */
import type { Checked, Finding, OwnCard, PutIn, Tried } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import { Dialog, Tick } from '../parts/dialog'
import { Check } from '../parts/icons'
import type { Own } from '../shell/page'
import { Field, Form } from '../ui/form'
import { Going, Hint, Problem } from '../ui/states'
import type { SkillsActs } from './acts'
import { TO_START } from './acts-base'
import type { ShareAbout } from './acts-team'
import { Cancel } from './dialogs'
import { adminsIn, isAdminIn, localOf, type SkillsState } from './state'
import { deciders, giveWord, triedWords } from './words'

type Mine = Own<SkillsState, SkillsActs>
type Given = { app: App; own: Mine; about: unknown }
type Draft = { card: OwnCard | null; trouble: string; version: string; hows: Record<string, string>; open: string[]; words: string; tried: Tried | null; isTrying: boolean }
const valueOf = (event: Event) => (event.target as HTMLInputElement).value

const titleOf = (state: SkillsState, names: string[], isUpdate: boolean): string => {
  const what = names.length === 1 ? ` ${names[0]} ` : `这 ${names.length} 个`
  return isAdminIn(state) ? `发布${what}${isUpdate ? '的新版' : '给团队'}` : `把${what}提给 ${deciders(adminsIn(state))}`
}
/** One sentence for everybody who reads of it, or none: why it is there, or what is another in it now. */
function Why({ isUpdate, why, onChange }: { isUpdate: boolean; why: string; onChange: (why: string) => void }) {
  return html`
    <${Field} label=${isUpdate ? '改了什么' : '为什么要放进团队'}>
      <textarea id="skills-why" class="input" rows="3" aria-label=${isUpdate ? '改了什么' : '为什么要放进团队'} value=${why} placeholder=${isUpdate ? '可以不写。例如：少写了一步，补上' : '可以不写。例如：谁会用到、省了什么事'} onInput=${(event: Event) => onChange(valueOf(event))}></textarea>
    <//>`
}
const whatComes = (state: SkillsState) => html`<div class="small muted">${isAdminIn(state) ? '发布以后，团队里每个人都能在“团队”里装它。' : '管理员看过以后会发布或者退回。'}</div>`

// ----- skills -----

type Settled = Record<string, 'fine' | 'with' | undefined>
const kindIs = (kind: Finding['kind']) => (one: Finding) => one.kind === kind

export function Share({ app, own: { state, acts }, about }: Given) {
  const { doubts, servers } = about as ShareAbout
  const [why, setWhy] = useState('')
  const [settled, setSettled] = useState<Settled>({})
  const [isGoing, setGoing] = useState(false)
  const [wrong, setWrong] = useState<Record<string, string>>({})
  const [left, setLeft] = useState(doubts)
  const isAdmin = isAdminIn(state)
  const isUpdate = left.every(({ key }) => localOf(state, 'skill').find((one) => one.key === key)?.state === 'changed')
  /** Whether somebody needs another skill for it is their own affair: it is shared without that as well. */
  const isReady = ({ key, findings }: Checked) => !findings.some(kindIs('stop')) && (!findings.some(kindIs('ask')) || settled[key] === 'fine')
  const ready = left.filter(isReady)
  const go = async () => {
    setGoing(true)
    const said = why.trim()
    const [shared, failed, sent] = [[] as string[], {} as Record<string, string>, [] as PutIn[]]
    for (const one of ready) {
      const answer = await acts.ask('skills.share', { key: one.key, why: said, note: isAdmin ? said : '', settled: one.findings.flatMap(({ kind, mark }) => (kind === 'ask' && mark ? [mark] : [])) })
      if (!answer.ok) {
        failed[one.key] = answer.text
        continue
      }
      shared.push(one.key)
      sent.push(answer.value)
      if (settled[`with ${one.key}`] !== 'with') continue
      for (const { other } of one.findings.filter(kindIs('with'))) {
        const key = localOf(state, 'skill').find(({ name }) => name === other)?.key
        const also = key ? await acts.ask('skills.share', { key, why: said, note: isAdmin ? said : '' }) : null
        if (also && !also.ok) acts.tell('warn', `${other} 没有一起${isAdmin ? '发布' : '提'}：${also.text}`)
      }
    }
    setGoing(false)
    setWrong(failed)
    acts.saidOf(sent, isUpdate)
    const still = left.filter(({ key }) => !shared.includes(key))
    setLeft(still)
    if (still.length > 0) return
    if (servers.length > 0) app.acts.openPageDialog('skills', 'cards', { keys: servers })
    else app.acts.closeDialog()
  }
  return html`
    <${Dialog} isDrawer title=${titleOf(state, left.map(({ name }) => name), isUpdate)} filled=${why.trim() !== ''} onClose=${app.acts.closeDialog}
      foot=${html`<${Cancel} app=${app} name=${isAdmin ? '先不发' : '先不提'} /><button class="btn pri" disabled=${ready.length === 0 || isGoing} onClick=${() => void go()}>${isGoing ? '正在送…' : `${giveWord(isAdmin, isUpdate)}${left.length > 1 && ready.length > 0 ? `，${ready.length} 个` : ''}`}</button>`}>
      <${Form}>
        ${left.map((one) => html`<${Found} key=${one.key} acts=${acts} one=${one} isMany=${left.length > 1} isFine=${settled[one.key] === 'fine'} isWith=${settled[`with ${one.key}`] === 'with'} isAdmin=${isAdmin} wrong=${wrong[one.key]}
          onFine=${(isFine: boolean) => setSettled({ ...settled, [one.key]: isFine ? 'fine' : undefined })} onWith=${(isWith: boolean) => setSettled({ ...settled, [`with ${one.key}`]: isWith ? 'with' : undefined })} />`)}
        <${Why} isUpdate=${isUpdate} why=${why} onChange=${setWhy} />
        ${whatComes(state)}
      <//>
    <//>`
}

/** What was found in one, line by line, with the value itself hidden. */
function Found({ acts, one: { key, name, findings }, isMany, isFine, isWith, isAdmin, wrong, onFine, onWith }: { acts: SkillsActs; one: Checked; isMany: boolean; isFine: boolean; isWith: boolean; isAdmin: boolean; wrong?: string; onFine: (isFine: boolean) => void; onWith: (isWith: boolean) => void }) {
  const [stops, asks, others, notes] = (['stop', 'ask', 'with', 'note'] as const).map((kind) => findings.filter(kindIs(kind)))
  const line = (finding: Finding, nth: number) => html`
    <div key=${nth} class="skills-found">
      <div class="small">${finding.file ? `${finding.file}${finding.line ? ` 第 ${finding.line} 行` : ''}：` : ''}${finding.text}</div>
      ${finding.shown && html`<div class="skills-words">${finding.shown}</div>`}
      ${finding.file && html`<button class="btn sm" onClick=${() => void acts.showFolder(key, finding.file)}>打开文件夹</button>`}
    </div>`
  return html`
    <${Field} label=${isMany ? name : '先查有没有密码'}>
      ${stops.length + asks.length === 0 && html`<div class="skills-fine"><${Check} />没查到密码</div>`}
      ${stops.length > 0 && html`<${Problem} what="这样放不进团队，改掉再来">${stops.map(line)}<//>`}
      ${asks.length > 0 && html`<${Hint} tone="warn">像是密码。放进团队，大家都能看到：${asks.map(line)}<//><${Tick} on=${isFine} title="是例子，照样送" about=${isAdmin ? '' : '管理员会看到这一句'} onChange=${onFine} />`}
      ${others.length > 0 && html`<${Tick} on=${isWith} title=${`把 ${others.map(({ other }) => other).join('、')} 也一起送`} about=${others.map(({ text }) => text).join('，')} onChange=${onWith} />`}
      ${notes.map(({ text }, nth) => html`<div key=${nth} class="small muted anywhere">${text}</div>`)}
      ${wrong && html`<${Problem} what="没有送出去" why=${wrong} />`}
    <//>`
}

// ----- MCP servers -----

export function Cards({ app, own, about }: Given) {
  return html`<${CardsToShare} app=${app} own=${own} keys=${(about as { keys: string[] }).keys} />`
}

/** `address`: at which others reach what only this computer has, by the key of the server. */
function CardsToShare({ app, own: { state, acts }, keys, address }: { app: App; own: Mine; keys: string[]; address?: string }) {
  const [left, setLeft] = useState(keys)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [why, setWhy] = useState('')
  const isAdmin = isAdminIn(state)
  const [isGoing, setGoing] = useState(false)
  const [wrong, setWrong] = useState<Record<string, string>>({})
  const change = (key: string, more: Partial<Draft>) => setDrafts((all) => ({ ...all, [key]: { ...(all[key] ?? { card: null, trouble: '', version: '', hows: {}, open: [], words: '', tried: null, isTrying: false }), ...more } }))
  const more = (version: string) => ({ ...(version && { version }), ...(address && { address }) })
  const read = async (key: string, version = '') => {
    const answer = await acts.ask('skills.card', { key, ...more(version) })
    if (!answer.ok) return change(key, { trouble: answer.text })
    const { card, about } = answer.value
    change(key, { card: answer.value, trouble: '', words: about, hows: Object.fromEntries(card.keys.map(({ name, how }) => [name, how])) })
  }
  /** Only by a press: what it starts stands over the button. */
  const attempt = async (key: string) => {
    change(key, { isTrying: true, tried: null })
    const { version = '', card } = drafts[key]
    const tried = await acts.ask('skills.tryOwn', { key, version: version || card!.version?.version }, TO_START)
    change(key, { isTrying: false, tried: tried.ok ? tried.value : { kind: 'odd', said: tried.text } })
  }
  const newest = async (key: string) => {
    const answer = await acts.ask('skills.newest', { key })
    if (!answer.ok || !answer.value) return change(key, { trouble: answer.ok ? '没有问到现在最新的是哪一版，自己写上一个' : answer.text })
    change(key, { version: answer.value.version })
    void read(key, answer.value.version)
  }
  useEffect(() => { for (const key of keys) void read(key) }, [])
  const lacks = ({ card, hows, open, trouble }: Draft) => !card || trouble !== '' || card.needsVersion || card.card.keys.some(({ name }) => !open.includes(name) && !hows[name]?.trim())
  const ready = left.filter((key) => drafts[key] && !lacks(drafts[key]))
  const localBy = (key: string) => localOf(state, 'mcp').find((one) => one.key === key)
  const nameOf = (key: string) => localBy(key)?.name ?? ''
  const isUpdate = left.every((key) => localBy(key)?.state === 'changed')
  const go = async () => {
    setGoing(true)
    const [shared, failed, sent] = [[] as string[], {} as Record<string, string>, [] as PutIn[]]
    for (const key of ready) {
      const { card, version, hows, open, words, tried } = drafts[key]
      const works = tried?.kind === 'works' ? { tools: tried.tools.length, tokens: tried.tokens, toolNames: tried.tools.map(({ name }) => name) } : null
      const answer = await acts.ask('skills.shareServer', { key, ...more(version || card!.version?.version || ''), hows, open, about: words.trim(), tried: works, login: tried?.kind === 'login', note: isAdmin ? why.trim() : '', why: why.trim() })
      if (answer.ok) {
        shared.push(key)
        sent.push(answer.value)
      } else failed[key] = answer.text
    }
    setGoing(false)
    setWrong(failed)
    acts.saidOf(sent, isUpdate)
    const still = left.filter((key) => !shared.includes(key))
    setLeft(still)
    if (still.length === 0) app.acts.closeDialog()
  }
  const isMany = keys.length > 1
  return html`
    <${Dialog} isDrawer title=${titleOf(state, left.map(nameOf), isUpdate)} filled=${why.trim() !== '' || Object.values(drafts).some(({ hows }) => Object.values(hows).some(Boolean))} onClose=${app.acts.closeDialog}
      foot=${html`<${Cancel} app=${app} name=${isAdmin ? '先不发' : '先不提'} /><button class="btn pri" disabled=${ready.length === 0 || isGoing} onClick=${() => void go()}>${isGoing ? '正在送…' : `${giveWord(isAdmin, isUpdate)}${left.length > 1 && ready.length > 0 ? `，${ready.length} 个` : ''}`}</button>`}>
      <${Form}>
        ${left.map((key) => html`<${OneCard} key=${key} name=${nameOf(key)} isMany=${isMany} draft=${drafts[key]} wrong=${wrong[key]} onChange=${(more: Partial<Draft>) => change(key, more)} canTry=${!address} onVersion=${(version: string) => { change(key, { version }); void read(key, version) }} onNewest=${() => newest(key)} onTry=${() => attempt(key)} />`)}
        <${Why} isUpdate=${isUpdate} why=${why} onChange=${setWhy} />
        <div class="small muted">密钥只有名字，值不离开你的电脑。</div>
        ${whatComes(state)}
      <//>
    <//>`
}

/** `canTry`: not when it is to go to another address than here: the keys of this one are for this one. */
function OneCard({ name, isMany, draft, wrong, canTry, onChange, onVersion, onNewest, onTry }: {
  name: string; isMany: boolean; draft?: Draft; wrong?: string; canTry: boolean; onChange: (more: Partial<Draft>) => void; onVersion: (version: string) => void; onNewest: () => Promise<void>; onTry: () => Promise<void>
}) {
  const [typed, setTyped] = useState('')
  const [isAsking, setAsking] = useState(false)
  if (!draft?.card) return html`<${Field} label=${isMany ? name : '同事那边会怎样'}>${draft?.trouble ? html`<${Problem} what="没读到它" why=${draft.trouble} />` : html`<${Going}>正在看它启动的是哪一版<//>`}<//>`
  const { card: { card, line, open: mayBeOpen, version, needsVersion }, hows, open, words, tried, isTrying } = draft
  const works = tried && triedWords(tried)
  return html`
    <${Field} label=${`${isMany ? `${name}：` : ''}${card.type === 'command' ? '同事那边会启动' : '同事会连到'}`} about=${version && version.from !== 'fixed' && `你这里没写死版本，大家用的固定在你现在用的 ${version.version}。`}>
      <div class="skills-words">${line}</div>
      ${card.inside && html`<div class="small muted">是内网地址，同事要在公司网络里或者连着 VPN。</div>`}
      ${needsVersion && html`
        <${Hint} tone="warn">没写死版本，也看不出你用的是哪一版。写上一个，大家装的才是同一个。
          <div class="row gap6 mt4"><input class="input" aria-label="版本" placeholder="例如 1.4.2" value=${typed} onInput=${(event: Event) => setTyped(valueOf(event).trim())} /><button class="btn sm" disabled=${!typed} onClick=${() => onVersion(typed)}>固定</button><button class="btn sm" disabled=${isAsking} onClick=${() => { setAsking(true); void onNewest().then(() => setAsking(false)) }}>${isAsking ? '正在查…' : '用现在最新的'}</button></div><//>`}
      ${!needsVersion && canTry && !works && html`<div><button class="btn sm" disabled=${isTrying} onClick=${() => void onTry()}>${isTrying ? '正在试…' : card.type === 'command' ? '在这台电脑上启动它，试一下' : '用你的密钥连一下，试试'}</button></div>`}
      ${!canTry && html`<div class="small muted">换了地址的，这里不试：你填过的密钥是给原来那个地址的。</div>`}
      ${works && html`<div class=${`small ${works.isGood ? 'muted' : 'warnfg'}`}>${tried!.kind === 'login' ? '试过了：要登录，同事用他自己的账号' : works.isGood ? `试过了：能${card.type === 'command' ? '启动' : '连上'}，${works.text}` : `在你这里没试成：${works.text}。也能送，但同事多半也用不了`}</div>`}
    <//>
    <${Field} label="一句话，它能做什么"><input class="input" aria-label="它能做什么" value=${words} placeholder="例如：查线上日志" onInput=${(event: Event) => onChange({ words: valueOf(event) })} /><//>
    ${card.keys.map(({ name: key }) => html`
      <${Field} key=${key} label=${`${key}${open.includes(key) ? '：值给大家看' : '：同事自己填，去哪里拿？'}`}>
        ${!open.includes(key) && html`<input class="input" aria-label=${`${key} 去哪里拿`} value=${hows[key] ?? ''} placeholder="例如：日志系统的“个人设置”里生成，只读就够" onInput=${(event: Event) => onChange({ hows: { ...hows, [key]: valueOf(event) } })} />`}
        ${mayBeOpen[key] !== undefined && html`<${Tick} on=${open.includes(key)} title=${`这个值给大家看：${mayBeOpen[key]}`} onChange=${(isOn: boolean) => onChange({ open: isOn ? [...open, key] : open.filter((one) => one !== key) })} />`}
      <//>`)}
    ${wrong && html`<${Problem} what="没有送出去" why=${wrong} />`}`
}

/** At which address others reach what only this computer has. */
export function OtherAddress({ app, own, about }: Given) {
  const { key, name } = about as { key: string; name: string }
  const [address, setAddress] = useState('')
  const [isThere, setThere] = useState(false)
  if (isThere) return html`<${CardsToShare} app=${app} own=${own} keys=${[key]} address=${address} />`
  const isAddress = /^https?:\/\/[^\s/]+/i.test(address) && !/^https?:\/\/(?:localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(address)
  return html`
    <${Dialog} isDrawer title=${`让大家都能用 ${name}`} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} /><button class="btn pri" disabled=${!isAddress} onClick=${() => setThere(true)}>接着看卡片</button>`}>
      <${Form}>
        <div>它现在的地址只在你的电脑上有。先把它放到大家连得到的机器上，再写那边的地址。</div>
        <${Field} label="别人也连得上的地址" about="你自己那份不变。"><input class="input mono" aria-label="别人也连得上的地址" value=${address} placeholder="https://…" onInput=${(event: Event) => setAddress(valueOf(event).trim())} /><//>
      <//>
    <//>`
}
