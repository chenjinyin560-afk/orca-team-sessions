/**
 * What is said where this Orca has another copy of the plugin: on the page where one joins before anything else, as whoever
 * has just installed this one is in the team already, and over the lists once both are. A login cannot be taken from the one
 * to the other (see src/two-copies), so whoever goes on with this one is told how to bring it, step by step.
 */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { LINK_FIELD } from '../logic/invitation'
import { NotDone } from '../parts/not-done'
import type { State } from '../store'

type Copies = State['copies']

const nameOf = ({ other }: Copies): string => `${other!.from === 'folder' ? '从压缩包装的那一份' : '从网址装的那一份'}${other!.version && `，${other!.version} 版`}`
/** The panel says this of a press that Orca did not take. */
const BY_HAND = '。也可以在 Orca 左边的“插件”里做'
const NotTaken = ({ failure }: Copies) => failure && html`<${NotDone} what="没有做成" failure=${{ ...failure, text: `${failure.text}${BY_HAND}` }} />`

/** What makes the string for another computer is called otherwise in the first release, and some packages of that had it as it is now. */
const whereToFind = ({ other }: Copies): string => (/^0\.1\./.test(other!.version)
  ? '点它右上角的齿轮，在“我的电脑”里点“生成登录码”（有的写着“＋ 添加电脑”，点它再选“那台也装了 Orca”）'
  : '点它右上角的齿轮，在“我的电脑”里点“＋ 添加电脑”，选“那台也装了 Orca”')

/** On the page where one joins. */
export function OtherCopyHere({ app: { state: { copies }, acts } }: { app: App }) {
  const { other, isMoving, doing } = copies
  if (!other) return null
  if (!other.isConnected && !other.onlyReads) {
    return html`
      <div class="note plain mt12">Orca 里还装着另一份团队会话（${nameOf(copies)}），它没有加入团队。两份只留一份。
        <button class="link" disabled=${doing !== null} onClick=${() => acts.turnOffCopy('other')}>停用那一份</button>
        <${NotTaken} ...${copies} />
      </div>`
  }
  return html`
    <div class="note info mt12" role="status">
      <b>${other.isConnected ? `这台电脑上已经有一份团队会话连着（${nameOf(copies)}），两份只留一份。` : `这台电脑上已经有一份团队会话加入了团队（${nameOf(copies)}），只看同事的，没有连这台电脑。两份只留一份。`}</b>
      <div class="row gap6 mt8"><span class="grow">用原来的：把这一份停用就行。</span><button class="btn sm" disabled=${doing !== null} onClick=${() => acts.turnOffCopy('this')}>${doing === 'this' ? '正在停用…' : '停用这一份'}</button></div>
      <div class="row gap6 mt8"><span class="grow">换到这一份：还是你，共享过的会话都在。</span><button class="btn sm" aria-expanded=${isMoving} onClick=${acts.moveHere}>${isMoving ? '收起' : '换过来'}</button></div>
      ${isMoving && html`
        <ol class="small mt8" style="margin-bottom:0;padding-left:18px">
          <li><button class="link" disabled=${doing !== null} onClick=${acts.showOtherCopy}>打开原来的那份</button>，${whereToFind(copies)}，再点“复制”。</li>
          <li class="mt4">回到这里，贴到下面“${LINK_FIELD}”里，点“加入”。</li>
          <li class="mt4">加入以后，最上面会有“停用那一份”，点一下就换好了。</li>
        </ol>
        <div class="tiny muted mt4">Orca 给每一份各锁着一个登录，互相读不到，所以要你自己带过来。</div>`}
      <${NotTaken} ...${copies} />
    </div>`
}

/** Over the lists: both read this computer's sessions now. */
export function BothConnected({ app: { state: { copies }, acts } }: { app: App }) {
  if (!copies.other?.isConnected) return null
  return html`
    <div class="bars"><div class="bar" role="status">
      <b>另一份团队会话（${nameOf(copies)}）也连着这台电脑，两份只留一份。</b>留这一份就 <button class="link" disabled=${copies.doing !== null} onClick=${() => acts.turnOffCopy('other')}>${copies.doing === 'other' ? '正在停用…' : '停用那一份'}</button>
      <${NotTaken} ...${copies} />
    </div></div>`
}
