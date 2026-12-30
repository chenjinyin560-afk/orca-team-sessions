/** What people wrote on a defect, with its pictures: those are downloaded with this person's own login, piece by piece, as a page in Orca can open no address. */
import { inOneLine, partsOf } from '../../../feishu/project/rich-text'
import type { Attached, DefectRef, Piece } from '../../../feishu/project/protocol'
import type { Answer } from '../../../protocol'
import { html, useEffect, useMemo, useState } from '../../lib/preact-htm.mjs'
import { Markdown } from '../../parts/markdown'
import type { ProjectActs } from './acts'
import { Spin } from './parts'

type Got = { url: string; type: string } | { why: string }
/** What was downloaded while the panel is open: a picture is looked at more than once. The oldest goes when there are too many. */
const got = new Map<string, Promise<Got>>()
const MOST = 40

async function fetchAll(ask: ProjectActs['ask'], ref: DefectRef, address: string): Promise<Got> {
  let [data, type] = ['', '']
  for (let from: number | null = 0; from !== null;) {
    const answer: Answer<Piece> = await ask('feishu.project.piece', { ...ref, address, from })
    if (!answer.ok) return { why: answer.text }
    // Every piece but the last ends where three bytes do: together they are one text in base64 again.
    data += answer.value.data
    type = answer.value.type
    from = answer.value.next
  }
  return { url: `data:${type};base64,${data}`, type }
}

function download(ask: ProjectActs['ask'], ref: DefectRef, address: string): Promise<Got> {
  const known = got.get(address) ?? fetchAll(ask, ref, address)
  got.delete(address)
  got.set(address, known)
  if (got.size > MOST) got.delete(got.keys().next().value!)
  void known.then((one) => { if ('why' in one) got.delete(address) })
  return known
}

export function Picture({ acts, refTo, name, address }: { acts: ProjectActs; refTo: DefectRef; name: string; address: string }) {
  const [shown, setShown] = useState<Got | null>(null)
  const [isLarge, setLarge] = useState(false)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let isGone = false
    setShown(null)
    void download(acts.ask, refTo, address).then((one) => { if (!isGone) setShown(one) })
    return () => { isGone = true }
  }, [address, tries])
  if (shown === null) return html`<div class="feishu-picture small muted" role="status"><${Spin} /> 正在取图……</div>`
  if ('why' in shown) return html`<div class="feishu-picture small muted">图没有取到：${shown.why} <button class="link" onClick=${() => setTries(tries + 1)}>再取一次</button></div>`
  if (!shown.type.startsWith('image/')) return html`<div class="feishu-picture small muted">${name || '附件'}：这里看不了，到飞书里打开</div>`
  return html`<button class=${`feishu-shot ${isLarge ? 'large' : ''}`} title=${isLarge ? '缩小' : '放大'} aria-label=${`${name || '图片'}，${isLarge ? '缩小' : '放大'}`} onClick=${() => setLarge(!isLarge)}><img src=${shown.url} alt=${name || '图片'} /></button>`
}

/** Feishu has every mention and picture with a note of its own behind it; people read it without. */
export function RichText({ acts, refTo, text }: { acts: ProjectActs; refTo: DefectRef; text: string }) {
  const parts = useMemo(() => partsOf(text), [text])
  return html`<div class="feishu-text">${parts.map((part, at) => ('words' in part
    ? html`<${Markdown} key=${at} text=${part.words} sought=${NONE} onLink=${acts.openLink} />`
    : html`<${Picture} key=${part.picture.address} acts=${acts} refTo=${refTo} name=${part.picture.name} address=${part.picture.address} />`))}</div>`
}
const NONE: string[] = []

/** A file that is attached: a picture is shown when it is pressed, anything else is opened in Feishu, which knows what to do with it. */
export function File({ acts, refTo, file, link }: { acts: ProjectActs; refTo: DefectRef; file: Attached; link: string }) {
  const [isOpen, setOpen] = useState(false)
  const isPicture = /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)
  const size = file.bytes ? `，${file.bytes > 1_048_576 ? `${(file.bytes / 1_048_576).toFixed(1)} MB` : `${Math.ceil(file.bytes / 1024)} KB`}` : ''
  return html`
    <div class="small"><button class="link" onClick=${() => (isPicture ? setOpen(!isOpen) : acts.openLink(link))}>${file.name}</button><span class="muted">${size}${isPicture ? '' : '，在飞书里打开'}</span></div>
    ${isOpen && html`<${Picture} acts=${acts} refTo=${refTo} name=${file.name} address=${file.address} />`}`
}

/** `most`: so many characters of it at most. */
export function inShort(text: string, most: number): string {
  const line = inOneLine(text)
  return line.length > most ? `${line.slice(0, most)}…` : line
}
