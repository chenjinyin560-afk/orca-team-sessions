/** The pictures of a comment that is not sent, small, each to be taken out again: this person sees all that goes to Feishu in their name. */
import type { DefectRef, Pasted } from '../../../feishu/project/protocol'
import { html, useEffect, useState } from '../../lib/preact-htm.mjs'
import type { ProjectActs } from './acts'
import { Spin } from './parts'

/** What was put in while the panel is open; of one from before, the worker has it. */
export const shown = new Map<string, string>()

async function fetchOwn({ ask, loginNow }: ProjectActs, picture: Pasted): Promise<string> {
  const login = loginNow()
  if (!login) return ''
  let data = ''
  for (let from: number | null = 0; from !== null;) {
    const answer: Awaited<ReturnType<typeof ask<'feishu.project.ownPicture'>>> = await ask('feishu.project.ownPicture', { login, picture, from })
    if (!answer.ok) return ''
    data += answer.value.data
    from = answer.value.next
  }
  const url = `data:${picture.type};base64,${data}`
  shown.set(picture.id, url)
  return url
}

function OwnPicture({ acts, defect, picture, isSending }: { acts: ProjectActs; defect: DefectRef; picture: Pasted; isSending: boolean }) {
  const [url, setUrl] = useState<string | null>(shown.get(picture.id) ?? null)
  useEffect(() => {
    let isGone = false
    if (url === null) void fetchOwn(acts, picture).then((one) => { if (!isGone) setUrl(one) })
    return () => { isGone = true }
  }, [picture.id])
  return html`
    <span class="feishu-own" title=${picture.name}>
      ${url ? html`<img src=${url} alt=${picture.name} />` : html`<span class="tiny muted">${url === null ? html`<${Spin} />` : `${picture.name} 不在了，去掉重放`}</span>`}
      <button aria-label=${`不放 ${picture.name}`} title="不放这张" disabled=${isSending} onClick=${() => acts.removePicture(defect, picture.id)}>×</button>
    </span>`
}

export const OwnPictures = ({ acts, defect, pictures, isSending }: { acts: ProjectActs; defect: DefectRef; pictures: Pasted[]; isSending: boolean }) => html`
  <div class="row gap6 wrap">${pictures.map((picture) => html`<${OwnPicture} key=${picture.id} acts=${acts} defect=${defect} picture=${picture} isSending=${isSending} />`)}</div>`
