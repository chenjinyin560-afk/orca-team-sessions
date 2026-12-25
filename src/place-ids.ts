/** What stands for a workspace in the panel and in the worker alike. */

/** A folder that is none of Orca's yet goes by this and its path, where a workspace goes by the id that Orca has for it: see new-places.ts. */
export const NEW = 'new:'
export const isNewPlace = (workspaceId: string) => workspaceId.startsWith(NEW)
