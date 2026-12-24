/**
 * What the server can do beyond what the released one did comes in blocks, and each has a name here. Whoever runs the
 * server turns one off by itself while it runs, with `node server/switch.mjs off <name>`: its routes are not there
 * then, as on a server from before there was that block, and a plugin that asks what the server can do does not
 * offer what needs them. What a block decided before still holds, and what it does to keep people safe goes on.
 */
export const FEATURES = ['safety']

/** @param {import('./store.mjs').Store} store */
export function createFeatures(store) {
  // For every login, also that of a computer: each program has to know what it can ask for.
  const routes = [['GET', '/api/features', {}, () => ({ features: FEATURES.filter((name) => !isOff(name)) })]]
  return { routes, optionsOf }

  function isOff(name) {
    return store.featuresOff().includes(name)
  }

  /** What every route of a block has among its options: it is not there while the block is turned off. */
  function optionsOf(name) {
    return { off: () => isOff(name) }
  }
}
