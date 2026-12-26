/** Different for every job and every message of a person, which is all it has to be. */
export const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
