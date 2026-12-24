/**
 * Whether the panel is in sight: only this says so. Orca keeps the page while the sidebar shows something else, or is
 * closed (`whenHidden` in the manifest), and sends it nothing about that; its manual says not to rely on being told. But
 * it takes the page out of what is drawn (RetainedPluginPanels.tsx there: `display: none` around the `<webview>`), and a
 * page that is not drawn is hidden to Chromium, as one in a window that is put away is. Seen so in Orca 1.4.318, where the
 * size of the page, its focus and what an IntersectionObserver says stay as they were.
 */
export type Sight = {
  isInSight(): boolean
  /** `listener` is called whenever that has changed. @returns ends it */
  watch(listener: () => void): () => void
}

export const sightOf = (page: Document): Sight => ({
  isInSight: () => !page.hidden,
  watch(listener) {
    page.addEventListener('visibilitychange', listener)
    return () => page.removeEventListener('visibilitychange', listener)
  }
})
