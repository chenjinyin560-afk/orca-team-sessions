/** Which pages the team has, for administrators. It holds at once, for everybody. */
import type { TeamPage } from '../../protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { OnOff, Section } from '../ui/form'

const ABOUT: Record<string, string> = {
  feishu: '看缺陷，群里 @ 机器人由会话回答', knowledge: '每晚从会话里整理出来，AI 回答时能查', skills: '团队共用的技能和 MCP'
}

export function Pages({ app: { state, acts } }: { app: App }) {
  const { pages, doing, failed } = state.settings
  return html`
    <${Section} title="打开哪几块功能" about="关掉的，团队里谁都看不到；以前的都还在，再打开就有。">
      <${Reading} read=${pages} what="哪几块功能开着" retry=${acts.settings.readPages}>${(all: TeamPage[]) => html`
        <div class="u-form">${all.map(({ name, label, isOn }) => html`
          <div key=${name}>
            <${OnOff} label=${label} about=${ABOUT[name]} on=${isOn} isBusy=${doing.includes(`page ${name}`)} onChange=${(on: boolean) => acts.settings.turnPage(name, on)} />
            <${NotDone} what=${isOn ? '没有关掉' : '没有打开'} failure=${failed[`page ${name}`]} />
          </div>`)}</div>`}<//>
    <//>`
}
