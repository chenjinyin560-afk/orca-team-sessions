/**
 * A code to pass on. The words are on screen first; a press of its own copies them. Copying only works within a few
 * seconds of a press, which waiting for the worker may use up, so it is never done in the press that asks for the code.
 */
import { html } from '../lib/preact-htm.mjs'
import { linkOf, SERVER_FIELD } from '../logic/invitation'
import type { CodeKind } from '../logic/settings'
import type { Code } from '../settings-acts'

/** Older plugins ask for a name each time. */
const KEEPS_NAME = '要填名字就填你原来的，会沿用它。'

/**
 * Each kind of code has one `name`, which stands on the button that makes it, over it and before it where it is copied:
 * 邀请码 for who is not in the team, being new or having left, 登录码 for another computer of one's own, and 重新登录码 for
 * a member who cannot get in any more, whose other logins it ends. `way`: what whoever has it is to do with it; `byLink`:
 * the same where the server has a page for it, whose address stands under that; '' where the address alone is passed on, and
 * none for a code that lets a member back in, which ends their other logins: that is not to stand in the history of a browser.
 * A code that makes whoever has it somebody the team knows `lasts` less long than one for someone new.
 */
const CODES: Record<CodeKind, { name: string; whose: string; way: string; byLink?: string; lasts: string }> = {
  colleague: { name: '邀请码', whose: '把这段发给同事', way: '打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，填上你的名字，点“加入”。', byLink: '点开这个链接，照两步做，就加入团队会话了。打不开的话，把它整个贴进 Orca 右侧的“团队会话”：', lasts: '7 天' },
  return: { name: '邀请码', whose: '把这段发给这位同事', way: `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”，就用原来的身份回到团队，以前的会话还在。${KEEPS_NAME}SSH 和 WSL 的电脑要重新连接。`, lasts: '1 小时' },
  self: { name: '登录码', whose: '在你的另一台电脑上用', way: `在那台电脑上打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。${KEEPS_NAME}`, byLink: '', lasts: '7 天' },
  relogin: { name: '重新登录码', whose: '把这段发给这位同事', way: `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。${KEEPS_NAME}用了之后，原来的登录全部失效，SSH 和 WSL 的电脑要重新连接。`, lasts: '1 小时' }
}

/** For somebody who is about to install what they do not know. */
const WHO_SEES = '只有你自己点了“共享”的会话，同事才看得到；别的一直只在你的电脑上。'

/** @returns whether the words are on the clipboard now; a page in Orca may not use the newer way of copying */
export function copy(text: string): boolean {
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
  const before = document.activeElement as HTMLElement | null
  document.body.append(field)
  field.focus()
  field.select()
  let isCopied = false
  try {
    isCopied = document.execCommand('copy')
  } catch { /* not allowed here: it says so below */ }
  field.remove()
  before?.focus?.()
  return isCopied
}

/** `onCopied`: told whether a press on “复制” worked. `isOnlyShared`: nothing is on the server but what its owner shares, as far as that is known. */
export function CodeToPass({ code, isOnlyShared = false, onCopied }: { code: Code; isOnlyShared?: boolean; onCopied: (done: boolean) => void }) {
  const { name, whose, way, byLink, lasts } = CODES[code.kind]
  // Nothing stands behind the code alone: where a field takes the new lines away, that would be taken for a part of it.
  const sees = isOnlyShared && WHO_SEES
  const text = (code.hasPage && byLink !== undefined ? [byLink, linkOf(code), sees] : [way, sees, `${SERVER_FIELD}：${code.server}`, `${name}：${code.code}`]).filter(Boolean).join('\n')
  return html`
    <div class="mt8">
      <div class="small strong">${name}：${whose}</div>
      <pre class="code whole">${text}</pre>
      <div class="row gap6 mt4">
        <button class="btn sm" onClick=${() => onCopied(copy(text))}>复制</button>
        <span class="tiny" role="status" style=${code.copied === false ? 'color:var(--p-danger)' : 'color:var(--p-ok)'}>${code.copied === null ? '' : code.copied ? '已复制' : '没有复制上。选中上面这段，自己复制'}</span>
      </div>
      <div class="tiny muted mt4">${name}只能用一次，${lasts}内有效；再生成新的，不影响已经发出去的。</div>
    </div>`
}
