/**
 * The dialogs about MCP servers: the card on which one is shared, without a single key, and what is seen and filled in
 * before one is started here. What is typed as a key is in this dialog alone until it goes to where it is kept.
 */
import { mayBePut } from '../../../host/mcp/tried-words.mjs'
import { forAll } from '../../../host/skills/for-all.mjs'
import type { How, InstalledNow, Key, NameTaken, OwnCard, PutIn, ServerChanges, TeamServer, Tried } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { copy } from '../parts/code'
import { Choice, Dialog, Tick } from '../parts/dialog'
import type { Own } from '../shell/page'
import type { SkillsActs } from './acts'
import { TO_START } from './acts-base'
import type { UpdateAbout, Went } from './acts-install'
import { Cancel, Changed, ForAll, NotThere, Under, useShown } from './dialogs'
import { adminsIn, isAdminIn, teamOf, type SkillsState } from './state'
import { Where } from './where'
import { addedWords, deciders, goesFurther, howWords, triedWords, whose } from './words'

type Mine = Own<SkillsState, SkillsActs>
type Given = { app: App; own: Mine; about: unknown }
type Draft = { card: OwnCard | null; trouble: string; version: string; hows: Record<string, string>; open: string[]; words: string; tried: Tried | null; isTrying: boolean }
const valueOf = (event: Event) => (event.target as HTMLInputElement).value

// ----- sharing -----

/** `address`: at which others reach what only this computer has, by the key of the server. */
export function CardsToShare({ app, own: { state, acts }, keys, isUpdate, address }: { app: App; own: Mine; keys: string[]; isUpdate: boolean; address?: string }) {
  const [left, setLeft] = useState(keys)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [note, setNote] = useState('')
  const [why, setWhy] = useState('')
  const isAdmin = isAdminIn(state)
  const who = deciders(adminsIn(state))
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
  const nameOf = (key: string) => state.servers.value?.local.find((one) => one.key === key)?.name ?? ''
  const go = async () => {
    setGoing(true)
    const [shared, failed, sent] = [[] as string[], {} as Record<string, string>, [] as PutIn[]]
    for (const key of ready) {
      const { card, version, hows, open, words, tried } = drafts[key]
      const works = tried?.kind === 'works' ? { tools: tried.tools.length, tokens: tried.tokens, toolNames: tried.tools.map(({ name }) => name) } : null
      const answer = await acts.ask('skills.shareServer', { key, ...more(version || card!.version?.version || ''), hows, open, about: words.trim(), tried: works, login: tried?.kind === 'login', note: note.trim(), why: why.trim() })
      if (answer.ok) {
        shared.push(key)
        sent.push(answer.value)
      } else failed[key] = answer.text
    }
    setGoing(false)
    setWrong(failed)
    const still = left.filter((key) => !shared.includes(key))
    setLeft(still)
    if (shared.length > 0 && Object.keys(failed).length === 0) {
      app.acts.closeDialog()
      acts.saidOf(sent, isUpdate, still.length)
    }
  }
  const isMany = keys.length > 1
  return html`
    <${Dialog} title=${left.length === 1 ? (isAdmin ? `发布 ${nameOf(left[0])}${isUpdate ? ' 的新版' : ''}` : `把 ${nameOf(left[0])} 提给 ${who}`) : `${left.length} 个要你看一下`} filled=${Object.values(drafts).some(({ hows }) => Object.values(hows).some(Boolean))} onClose=${app.acts.closeDialog}
      foot=${html`<${Cancel} app=${app} name=${left.length === 1 ? '取消' : `跳过这 ${left.length - ready.length} 个`} /><button class="btn pri" disabled=${ready.length === 0 || isGoing || (!isAdmin && !why.trim())} onClick=${() => void go()}>${isGoing ? '正在送…' : `${isAdmin ? (isUpdate ? '发布新版' : '发布') : `提给 ${who}`}${left.length > 1 && ready.length > 0 ? `这 ${ready.length} 个` : ''}`}</button>`}>
      ${!isAdmin && html`<label class="lbl" for="skills-why">给他说一句，${isUpdate ? '改了什么、为什么' : '大家为什么用得上'}</label><input id="skills-why" class="input" value=${why} placeholder="例如：查线上日志，大家都要用" onInput=${(event: Event) => setWhy(valueOf(event))} />`}
      ${left.map((key) => html`<${OneCard} key=${key} name=${nameOf(key)} isMany=${isMany} draft=${drafts[key]} wrong=${wrong[key]} onChange=${(more: Partial<Draft>) => change(key, more)} canTry=${!address} onVersion=${(version: string) => { change(key, { version }); void read(key, version) }} onNewest=${() => newest(key)} onTry=${() => attempt(key)} />`)}
      ${isUpdate && html`<label class="lbl" for="skills-note">改了什么</label><input id="skills-note" class="input" value=${note} placeholder="可以不填" onInput=${(event: Event) => setNote(valueOf(event))} />`}
      <div class="small muted mt12">密钥只有名字，值不离开你的电脑。${isAdmin ? '' : `${who} 看过、发布以后，大家才装得了。`}</div>
    <//>`
}

/** `canTry`: not when it is to go to another address than here: the keys of this one are for this one. */
function OneCard({ name, isMany, draft, wrong, canTry, onChange, onVersion, onNewest, onTry }: {
  name: string; isMany: boolean; draft?: Draft; wrong?: string; canTry: boolean; onChange: (more: Partial<Draft>) => void; onVersion: (version: string) => void; onNewest: () => Promise<void>; onTry: () => Promise<void>
}) {
  const [typed, setTyped] = useState('')
  const [isAsking, setAsking] = useState(false)
  if (!draft?.card) return html`<div class=${isMany ? 'card mt8' : ''}>${isMany && html`<b class="mono">${name}</b>`}${draft?.trouble ? html`<div class="note danger mt4" role="alert">${draft.trouble}</div>` : html`<div class="small muted mt4" role="status">正在看它启动的是哪一版……</div>`}</div>`
  const { card: { card, line, open: mayBeOpen, version, needsVersion }, hows, open, words, tried, isTrying } = draft
  const works = tried && triedWords(tried)
  return html`
    <div class=${isMany ? 'card mt8' : ''}>
      ${isMany && html`<b class="mono">${name}</b>`}
      <div class="lbl">${card.type === 'command' ? '同事那边会启动' : '同事会连到'}</div><div class="code">${line}</div>
      ${version && version.from !== 'fixed' && html`<div class="tiny muted">你这里没写死版本，大家用的固定在你现在用的 ${version.version}。</div>`}
      ${needsVersion && html`
        <div class="note warn mt4">没写死版本，也看不出你用的是哪一版。写上一个，大家装的才是同一个。
          <div class="row gap6 mt4"><input class="input" aria-label="版本" placeholder="例如 1.4.2" value=${typed} onInput=${(event: Event) => setTyped(valueOf(event).trim())} /><button class="btn sm" disabled=${!typed} onClick=${() => onVersion(typed)}>固定</button><button class="btn sm" disabled=${isAsking} onClick=${() => { setAsking(true); void onNewest().then(() => setAsking(false)) }}>${isAsking ? '正在查…' : '用现在最新的'}</button></div></div>`}
      ${card.inside && html`<div class="tiny muted">是内网地址，同事要在公司网络里或者连着 VPN。</div>`}
      <div class="lbl">一句话，它能做什么</div><input class="input" aria-label="它能做什么" value=${words} placeholder="例如：查线上日志" onInput=${(event: Event) => onChange({ words: valueOf(event) })} />
      ${card.keys.map(({ name: key }) => html`
        <div key=${key} class="skills-part">
          <div class="lbl"><span class="mono">${key}</span><span class="muted skills-plain">${open.includes(key) ? '，值给大家看' : '，同事自己填。去哪里拿？'}</span></div>
          ${!open.includes(key) && html`<input class="input" aria-label=${`${key} 去哪里拿`} value=${hows[key] ?? ''} placeholder="例如：日志系统的“个人设置”里生成，只读就够" onInput=${(event: Event) => onChange({ hows: { ...hows, [key]: valueOf(event) } })} />`}
          ${mayBeOpen[key] !== undefined && html`<${Tick} on=${open.includes(key)} title=${`这个值给大家看：${mayBeOpen[key]}`} onChange=${(isOn: boolean) => onChange({ open: isOn ? [...open, key] : open.filter((one) => one !== key) })} />`}
        </div>`)}
      ${!needsVersion && canTry && !works && html`<div class="mt8"><button class="btn sm" disabled=${isTrying} onClick=${() => void onTry()}>${isTrying ? '正在试…' : card.type === 'command' ? '在这台电脑上启动它，试一下' : '用你的密钥连一下，试试'}</button><span class="tiny muted">　${card.type === 'command' ? '启动的就是上面那一行，问完它能做什么就关掉' : '连的就是上面那个地址'}，不试也能送</span></div>`}
      ${!canTry && html`<div class="tiny muted mt8">换了地址的，这里不试：你填过的密钥是给原来那个地址的。</div>`}
      ${works && html`<div class=${`tiny mt8 ${works.isGood ? 'muted' : 'warnfg'}`}>${tried!.kind === 'login' ? '试过了：要登录，同事用他自己的账号' : works.isGood ? `试过了：能${card.type === 'command' ? '启动' : '连上'}，${works.text}` : `在你这里没试成：${works.text}。也能送，但同事多半也用不了`}</div>`}
      ${wrong && html`<div class="note danger mt8" role="alert">没有送出去：${wrong}</div>`}
    </div>`
}

/** At which address others reach what only this computer has. */
export function OtherAddress({ app, own, about }: Given) {
  const { key, name } = about as { key: string; name: string }
  const [address, setAddress] = useState('')
  const [isThere, setThere] = useState(false)
  if (isThere) return html`<${CardsToShare} app=${app} own=${own} keys=${[key]} isUpdate=${false} address=${address} />`
  const isAddress = /^https?:\/\/[^\s/]+/i.test(address) && !/^https?:\/\/(?:localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(address)
  return html`
    <${Dialog} title=${`让大家都能用 ${name}`} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} /><button class="btn pri" disabled=${!isAddress} onClick=${() => setThere(true)}>接着看卡片</button>`}>
      <div>它现在的地址只在你的电脑上有。先把它放到大家连得到的机器上，再写那边的地址。</div>
      <label class="lbl" for="skills-address">别人也连得上的地址</label>
      <input id="skills-address" class="input mono" value=${address} placeholder="https://…" onInput=${(event: Event) => setAddress(valueOf(event).trim())} />
      <div class="tiny muted mt4">你自己那份不变。</div>
    <//>`
}

// ----- a colleague's -----

/** The fields for what everybody fills in themselves: dark, with where to get it beside each. */
function Keys({ keys, owner, values, onChange, isOptional = false }: { keys: Key[]; owner: string; values: Record<string, string>; onChange: (values: Record<string, string>) => void; isOptional?: boolean }) {
  if (keys.length === 0) return null
  return html`
    <div class="lbl">要你自己填${isOptional ? '（可以不填，只用来试一下）' : ''}</div>
    ${keys.map(({ name, how }) => html`
      <div key=${name} class="mt4"><span class="mono">${name}</span>
        <input class="input mt4" type="password" autocomplete="off" aria-label=${name} value=${values[name] ?? ''} onInput=${(event: Event) => onChange({ ...values, [name]: valueOf(event) })} />
        <div class="small muted mt4 anywhere">${owner}：${how}</div></div>`)}`
}

const isInCode = (how: How) => typeof how.where === 'object' && how.where.git === 'code'

/** What became of it, on each computer, and what this person has to do still. */
export function HowItWent({ own: { acts }, one, done }: { own: Mine; one: TeamServer; done: InstalledNow[] }) {
  const [isCopied, setCopied] = useState(false)
  const signIn = async (name: string) => {
    const key = (await acts.ask('skills.servers').then((answer) => (answer.ok ? answer.value.local : []))).find((each) => each.name === name && each.inOrca)?.key
    const answer = key ? await acts.ask('skills.signIn', { key }) : null
    if (answer?.ok) acts.openLink(answer.value.address)
    else acts.tell('warn', answer?.text ?? '到 Orca 的“设置 → MCP 服务器”里点它的“登录”')
  }
  const line = (isGood: boolean, words: unknown) => html`<div class="skills-checkline start"><span class=${isGood ? 'okfg' : 'dangerfg'}>${isGood ? '✓' : '✗'}</span><span class="grow anywhere">${words}</span></div>`
  return html`
      ${done.map(({ place, computer, put, tried, name, text, note }) => html`
        <div key=${place} class="mt4">
          ${done.length > 1 && html`<div class="lbl">${computer}</div>`}
          ${text && line(false, text)}
          ${note && line(false, note)}
          ${tried && line(triedWords(tried).isGood, tried.kind === 'works' ? `${one.card.type === 'command' ? '启动了' : '连上了'}，${triedWords(tried).text}` : triedWords(tried).text)}
          ${put?.way === 'orca' && line(true, `加进了 Orca 的 MCP 列表${name === one.name ? '' : `，叫 ${name}`}，Orca 里的 AI 都能用`)}
          ${put?.way === 'files' && line(true, `写进了 ${put.agents.join('、')} 自己的配置${name === one.name ? '' : `，叫 ${name}`}`)}
          ${put?.way === 'files' && put.skipped.map(({ agent, why }) => line(false, `${agent}：${why}`))}
          ${put?.way === 'once' && line(true, '在新开的终端里，这一个 Claude 有它')}
          ${put?.way === 'paste' && html`<div class="mt4">这台电脑上的 Orca 还没有这样的列表。把这一段粘贴到 Orca 的“设置 → MCP 服务器 → 自定义服务器”，把尖括号里的换成你的密钥：</div><pre class="code whole">${put.text}</pre><button class="btn sm" onClick=${() => setCopied(copy(put.text))}>${isCopied ? '已复制' : '复制'}</button>`}
          ${put && tried?.kind === 'login' && html`<div class="note warn mt8">还要登录一次，用你自己的账号。<button class="link inline" onClick=${() => void signIn(name)}>登录</button></div>`}
        </div>`)}`
}

function Added({ app, own, one, done, onAgain }: { app: App; own: Mine; one: TeamServer; done: InstalledNow[]; onAgain: () => void }) {
  const isThere = done.some(({ put }) => put)
  return html`
    <${Dialog} title=${`${one.name} ${addedWords(done)}`} onClose=${app.acts.closeDialog}
      foot=${html`${!isThere && html`<${Cancel} app=${app} name="算了" />`}<button class="btn pri" onClick=${isThere ? app.acts.closeDialog : onAgain}>${isThere ? '好了' : '再试一次'}</button>`}>
      <${HowItWent} own=${own} one=${one} done=${done} />
      ${isThere && html`<div class="small muted mt8">新的对话马上有。开着的终端要重启，Cursor 要关掉重开。</div>`}
    <//>`
}

/** What comes of each of the two ways, before either is pressed. */
function SameName({ clash: { taken, free, mayReplace, why, lost }, owner }: { clash: NameTaken; owner: string }) {
  return html`
    <div class="note warn mt8"><b>你已经有一个叫 ${taken} 的。</b>
      <div class="small">${mayReplace ? `换掉：用 ${owner} 的。你那个连同填过的密钥存在这台电脑上，点 ⋯ 能换回来。` : `不能换掉：${why}。`}</div>
      ${lost.length > 0 && html`<div class="small">你那个在 Orca 的列表里，填过的 ${lost.join('、')} Orca 不肯说出来：以后要换回来，得重新填。</div>`}
      <div class="small">两个都留：${owner} 的叫 ${free}。</div></div>`
}

/** Their own is to be there again, and Orca has told nobody what was filled in for it. */
export function LostKeys({ app, about }: Given) {
  const { name, line, keys } = about as { name: string; line: string; keys: string[] }
  const [isCopied, setCopied] = useState(false)
  return html`
    <${Dialog} title=${`${name}：还差一步`} onClose=${app.acts.closeDialog} foot=${html`<button class="btn pri" onClick=${app.acts.closeDialog}>知道了</button>`}>
      <div>团队的已经拿掉了。你原来那个在 Orca 的列表里，填过的 ${keys.join('、')} 只有 Orca 知道，现在没有了。到 Orca 的“设置 → MCP 服务器 → 自定义服务器”照这样加上，再填一次：</div>
      <div class="code mt8">${line}</div>
      <button class="btn sm mt4" onClick=${() => setCopied(copy(line))}>${isCopied ? '已复制' : '复制'}</button>
    <//>`
}

/** `isMoving`: it is here already, and is to be for other agents or somewhere else from now on. */
export function AddServer({ app, own, about }: Given) {
  const { id, how: first, from, isMoving = false } = about as { id: string; how: How; from?: { agent?: string; workspaceId?: string }; isMoving?: boolean }
  const { state, acts } = own
  const { shown, changed, look } = useShown(teamOf(state, 'mcp').find((each) => each.id === id) as TeamServer | undefined)
  const [picked, setHow] = useState<How>(first)
  const how = shown?.needed ? forAll(picked) : picked
  const [isChoosing, setChoosing] = useState(isMoving || Boolean(from))
  const [values, setValues] = useState<Record<string, string>>({})
  const [isAll, setAll] = useState(false)
  const [isGoing, setGoing] = useState(false)
  const [text, setText] = useState('')
  const [clash, setClash] = useState<NameTaken | null>(null)
  /** Of two of one name, which way was pressed last: theirs is put by, or both stay. */
  const [isReplacing, setReplacing] = useState(false)
  /** It cannot be put there whatever this person says to it. */
  const [isFinal, setFinal] = useState(false)
  const [done, setDone] = useState<InstalledNow[] | null>(null)
  useEffect(() => {
    let isStill = true
    void acts.ask('skills.serverName', { id, how }).then((answer) => { if (isStill) setClash(answer.ok ? answer.value : null) })
    return () => { isStill = false }
  }, [id, JSON.stringify(how)])
  if (!shown) return html`<${NotThere} app=${app} />`
  const { card, line, owner } = shown
  const isOnlyNames = isInCode(how)
  const isLacking = !isOnlyNames && card.keys.some(({ name }) => !values[name]?.trim())
  const go = async (replaces: boolean, anyway = false) => {
    setGoing(true)
    setReplacing(replaces)
    setText('')
    const answer = await acts.ask('skills.installServer', { id, fingerprint: shown.fingerprint, values, how, needed: shown.needed, ...(clash && (replaces ? { replaces } : { as: clash.free })), ...(anyway && { anyway }), ...(isMoving && { moves: true }) }, TO_START)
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
  if (done) return html`<${Added} app=${app} own=${own} one=${shown} done=${done} onAgain=${() => setDone(null)} />`
  const cannot = isLacking || isGoing || changed !== ''
  const buttons = clash && !isMoving
    ? html`<${Cancel} app=${app} name="不添加" /><button class="btn" disabled=${cannot} onClick=${() => void go(false)}>${isGoing && !isReplacing ? '正在试…' : '两个都留'}</button><button class="btn pri" disabled=${cannot || !clash.mayReplace} onClick=${() => void go(true)}>${isGoing && isReplacing ? '正在试…' : '换掉'}</button>`
    : html`<${Cancel} app=${app} /><button class="btn pri" disabled=${cannot} onClick=${() => void go(false)}>${isGoing ? '正在试…' : how.where === 'once' ? '用这一次' : isMoving ? '就这样，并试一下' : '添加并试一下'}</button>`
  return html`
    <${Dialog} title=${isMoving ? `${shown.name} 改装法` : `添加 ${shown.title}`} filled=${Object.values(values).some(Boolean)} onClose=${app.acts.closeDialog}
      foot=${buttons}>
      <${Under}>${whose(shown)}，第 ${shown.version} 版<//>
      <${Changed} changed=${changed} look=${() => { setText(''); look() }} />
      <div class="lbl">${card.type === 'command' ? '会在这台电脑上启动这个程序' : '会连到这个地址'}</div><div class="code">${line}</div>
      ${Object.keys(card.given).length > 0 && html`<div class="tiny muted anywhere">带着 ${Object.entries(card.given).map(([name, value]) => `${name}=${value}`).join('，')}</div>`}
      ${card.inside && html`<div class="tiny muted">在公司网络里，或者连着 VPN 才通。</div>`}
      ${clash && html`<${SameName} clash=${clash} owner=${owner} />`}
      <${Keys} keys=${card.keys} owner=${owner} values=${values} onChange=${(next: Record<string, string>) => { setValues(next); setText('') }} isOptional=${isOnlyNames} />
      ${card.keys.length > 0 && html`<div class="tiny muted mt8">${isOnlyNames ? '写进项目的只有名字。你自己电脑上要设好同名的环境变量，它才用得了。' : goesFurther(how, state.choices.value) ? '存在你选的每台电脑上。送过去之前先加密，团队服务器读不出来。' : '存在这台电脑上，不经过团队服务器。'}</div>`}
      ${text && html`<div class="note danger mt8" role="alert"><b>没有成：${text}。</b>${isFinal ? (card.keys.length > 0 ? '重新填一个再试。' : '') : html`<button class="link inline" onClick=${() => void go(isReplacing, true)}>先加上，以后再试</button>`}</div>`}
      ${card.tools !== null && html`<button class="fold mt8" aria-expanded=${isAll} onClick=${() => setAll(!isAll)}>${isAll ? '▾' : '▸'} 它能做的 ${card.tools} 件事</button>${isAll && html`<div class="small inset">${card.toolNames.map((tool) => html`<div key=${tool} class="mono">${tool}</div>`)}</div>`}`}
      ${shown.needed ? html`<${ForAll} how=${how} state=${state} />` : html`<div><button class="fold mt8" aria-expanded=${isChoosing} onClick=${() => setChoosing(!isChoosing)}>${isChoosing ? '▾' : '▸'} 装到：${howWords(how, state.choices.value)}</button></div>`}
      ${!shown.needed && isChoosing && html`<${Where} own=${own} kind="mcp" value=${how} onPick=${setHow} first=${from} isMoving=${isMoving} />`}
    <//>`
}

/** A newer version of one that is here: what is filled in stays, and only what is new is asked for. */
export function UpdateServer({ app, own, about }: Given) {
  const { id, rest = [] } = about as UpdateAbout
  const { state, acts } = own
  const one = useRef(teamOf(state, 'mcp').find((each) => each.id === id) as TeamServer | undefined).current
  const [changes, setChanges] = useState<ServerChanges | null>(null)
  const [isFinal, setFinal] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [text, setText] = useState('')
  const [isGoing, setGoing] = useState(false)
  useEffect(() => { void acts.ask('skills.serverChanges', { id }).then((answer) => (answer.ok ? setChanges(answer.value) : setText(answer.text))) }, [id])
  if (!one) return html`<${NotThere} app=${app} />`
  const go = async (anyway = false) => {
    setGoing(true)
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
    acts.say(`${one.name} 换成新版了${tried ? `，试过，${triedWords(tried).text}` : ''}`)
  }
  const leave = async () => {
    acts.lookAtNext(rest)
    await acts.leave(one)
  }
  // Two computers can have two older ones.
  const before = [...Map.groupBy(changes?.on ?? [], ({ before: line }) => line)].filter(([line]) => line !== one.line)
  const isOther = before.length > 0
  const given = Object.entries(one.card.given)
  return html`
    <${Dialog} title=${`${one.name} 有新版${rest.length > 0 ? `，后面还有 ${rest.length} 个` : ''}`} onClose=${app.acts.closeDialog}
      foot=${html`<button class="btn" onClick=${() => void leave()}>这一版不换</button><button class="btn pri" disabled=${!changes || isGoing || changes.newKeys.some(({ name }) => !values[name]?.trim())} onClick=${() => void go()}>${isGoing ? '正在试…' : '更新并试一下'}</button>`}>
      <${Under}>${one.owner} · ${changes ? `第 ${changes.from} 版 → ` : ''}第 ${one.version} 版<//>
      ${(changes?.notes ?? []).filter(({ note }) => note).map(({ version, note }) => html`<div key=${version} class="skills-quote">“${note}”</div>`)}
      <div class="lbl">${one.card.type === 'command' ? `会在这台电脑上启动的命令${isOther ? '变了' : ''}` : `会连到的地址${isOther ? '变了' : ''}`}</div>
      <div class="code skills-diff">${before.map(([line, on]) => html`<div key=${line} class="minus">- ${line || '（现在没有，或者被改过了）'}${changes!.on.length > 1 ? `　${on.map(({ computer }) => computer).join('、')}` : ''}</div>`)}<div class=${isOther ? 'plus' : ''}>${isOther ? '+ ' : ''}${one.line}</div></div>
      ${given.length > 0 && html`<div class="tiny muted anywhere">带着 ${given.map(([name, value]) => `${name}=${value}`).join('，')}</div>`}
      ${changes?.isElsewhere && changes.newKeys.length > 0 && html`<div class="small muted mt8">${one.card.type === 'address' ? '地址变了' : '变的不只是版本：从哪里下载、带的参数或者设置和原来不一样'}，原来填的密钥不会带过去，要再填一次。</div>`}
      ${changes && (changes.newKeys.length > 0 ? html`<${Keys} keys=${changes.newKeys} owner=${one.owner} values=${values} onChange=${setValues} />` : one.card.keys.length > 0 && html`<div class="small muted">密钥不用重填。</div>`)}
      ${text && html`<div class="note danger mt8" role="alert"><b>没有成：${text}。</b>${changes && !isFinal && html`<button class="link inline" onClick=${() => void go(true)}>先换上，以后再试</button>`}</div>`}
    <//>`
}

/** One of several that are added at once: all that it starts is seen, and what it needs is filled in, in its row. */
export function ManyServer({ own, one, how: common, onReady }: { own: Mine; one: TeamServer; how: How; onReady: (install: (() => Promise<Went>) | null) => void }) {
  const { acts } = own
  const how = one.needed ? forAll(common) : common
  const [values, setValues] = useState<Record<string, string>>({})
  const [isSeen, setSeen] = useState(false)
  // For whom it is, or what it starts, is another one: that has to be looked at.
  useEffect(() => setSeen(false), [one.needed, one.fingerprint])
  const [text, setText] = useState('')
  const [clash, setClash] = useState<NameTaken | null>(null)
  const [replaces, setReplaces] = useState(false)
  const isLacking = !isInCode(how) && one.card.keys.some(({ name }) => !values[name]?.trim())
  useEffect(() => {
    let isStill = true
    void acts.ask('skills.serverName', { id: one.id, how }).then((answer) => { if (isStill) setClash(answer.ok ? answer.value : null) })
    return () => { isStill = false }
  }, [one.id, JSON.stringify(how)])
  const isReplacing = replaces && Boolean(clash?.mayReplace)
  const install = async (): Promise<Went> => {
    const answer = await acts.ask('skills.installServer', { id: one.id, fingerprint: one.fingerprint, values, how, needed: one.needed, ...(clash && (isReplacing ? { replaces: true } : { as: clash.free })) }, TO_START)
    if (answer.ok && answer.value.some(({ put }) => put)) return { isThere: true, done: answer.value }
    const bad = answer.ok ? answer.value[0] : null
    setSeen(false)
    setText(answer.ok ? bad?.text ?? (bad?.tried ? triedWords(bad.tried).text : '没有加上') : answer.text)
    return { isThere: false }
  }
  useEffect(() => { onReady(isSeen && !isLacking ? install : null) }, [isSeen, isLacking, isReplacing, clash?.free, one.needed, one.fingerprint, JSON.stringify(values), JSON.stringify(how)])
  return html`
    <div class="skills-doubt">
      <div class="mono">${one.name}</div>
      <div class="code mt4">${one.line}</div>
      <${Keys} keys=${one.card.keys} owner=${one.owner} values=${values} onChange=${(next: Record<string, string>) => { setValues(next); setText('') }} isOptional=${isInCode(how)} />
      ${clash && html`
        <${SameName} clash=${clash} owner=${one.owner} />
        ${clash.mayReplace && html`<div role="radiogroup" aria-label=${`已经有一个叫 ${clash.taken} 的`}><${Choice} on=${!replaces} title="两个都留" about=${`新的叫 ${clash.free}`} onPick=${() => setReplaces(false)} /><${Choice} on=${replaces} title="换掉" about="我那个存起来，能换回来" onPick=${() => setReplaces(true)} /></div>`}`}
      ${text && html`<div class="note danger mt4" role="alert">没有成：${text}</div>`}
      ${one.needed && html`<${ForAll} how=${how} state=${own.state} />`}
      <${Tick} on=${isSeen} title=${one.card.type === 'command' ? '看过了，可以在这台电脑上启动它' : '看过了，可以连到这个地址'} onChange=${setSeen} />
    </div>`
}
