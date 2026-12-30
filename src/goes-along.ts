/**
 * What hangs on a session goes along when its chat is rewound: the agent goes on in another file then, and calls the session
 * otherwise, while for whoever has the chat it is the one that it was. A session that is shared stays the same one on the team
 * server, see `Library`; with it stay who may read and write there, the group that it answers in, and what waits for it. Here is
 * what goes by the name that the session has on this computer: the iterations that it is told of, which this Orca keeps, and
 * where it answers in Feishu although nobody shared it, which the team server does.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { wentWrong } from '../host/reports/why.mjs'
import { FOLLOWING, tellsAlong } from './feishu/project/subs'
import type { Team } from './team'

type Needs = { orca: Pick<OrcaWorkerApi, 'storage' | 'log'>; team: Pick<Team, 'link' | 'hostId' | 'tell'> }

export class GoesAlong {
  readonly #needs: Needs
  /** One after the other: a chat that is rewound twice goes on in the last of three. */
  #here: Promise<unknown> = Promise.resolve()
  #onServer: Promise<unknown> = Promise.resolve()

  constructor(needs: Needs) {
    this.#needs = needs
  }

  /** The chat that had the session `before` goes on in `now`. Never fails. `signal`: this person is not signed in here any more */
  rewound(before: string, now: string, signal: AbortSignal): Promise<unknown> {
    const { orca, team } = this.#needs
    const quietly = (what: string) => (error: Error) => { if (!signal.aborted) wentWrong(orca.log, `会话 ${before} 回溯以后换成了 ${now}，${what}没有跟过去`, error) }
    this.#here = this.#here.then(async () => {
      if (await tellsAlong(orca, before, now)) team.tell({ what: 'page', ...FOLLOWING })
    }).catch(quietly('它订的迭代'))
    // The server can be away just then: nobody presses this once more.
    this.#onServer = this.#onServer.then(() => team.link.callUntilReached('POST', '/api/feishu/bot/here/goes-on', { host: team.hostId, before, now }, signal)).catch((error: Error & { status?: number }) => {
      if (error.status !== 404) quietly('它在飞书里回答的地方')(error) // a server from before, or one without bots
    })
    return Promise.all([this.#here, this.#onServer])
  }
}
