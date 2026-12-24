/**
 * A code to pass on. The words are on screen first; a press of its own copies them. Copying only works within a few
 * seconds of a press, which waiting for the worker may use up, so it is never done in the press that asks for the code.
 */
import { html } from '../lib/preact-htm.mjs'
import type { CodeKind } from '../logic/settings'
import type { Code } from '../settings-acts'

/** What the join form calls its one field for every kind of code; what is passed on with a code points to it by this name. */
export const CODE_FIELD = '邀请码或登录码'

/**
 * Each kind of code has one `name`, which stands on the button that makes it, over it and before it where it is copied:
 * 邀请码 for who is not in the team, being new or having left, 登录码 for another computer of one's own, and 重新登录码 for
 * a member who cannot get in any more, whose other logins it ends. `way`: what whoever has it is to do with it.
 * A code that makes whoever has it somebody the team knows `lasts` less long than one for someone new.
 */
const CODES: Record<CodeKind, { name: string; whose: string; way: string; lasts: string }> = {
  colleague: { name: '邀请码', whose: '把这段发给同事', way: '在 Orca 右侧的“团队会话”里填下面两项和你的名字，就加入团队了。', lasts: '7 天' },
  return: { name: '邀请码', whose: '把这段发给这位同事', way: '在 Orca 右侧的“团队会话”里填下面两项，名字随便填，就能用原来的身份回到团队，以前的会话还在。SSH 和 WSL 的电脑要重新连接。', lasts: '1 小时' },
  self: { name: '登录码', whose: '在你的另一台电脑上用', way: `在那台电脑上打开 Orca 右侧的“团队会话”，填下面两项，登录码填在“${CODE_FIELD}”那一格。名字随便填，会沿用原来的。`, lasts: '7 天' },
  relogin: { name: '重新登录码', whose: '把这段发给这位同事', way: `在 Orca 右侧的“团队会话”里填下面两项，重新登录码填在“${CODE_FIELD}”那一格。名字随便填，会沿用原来的。用了之后，原来的登录全部失效，SSH 和 WSL 的电脑要重新连接。`, lasts: '1 小时' }
}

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

/** `onCopied`: told whether a press on “复制” worked. */
export function CodeToPass({ code, onCopied }: { code: Code; onCopied: (done: boolean) => void }) {
  const { name, whose, way, lasts } = CODES[code.kind]
  const text = `${way}\n服务器地址：${code.server}\n${name}：${code.code}`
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
