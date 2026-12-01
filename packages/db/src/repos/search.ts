/** Prefix search on every word. Only letters and digits reach to_tsquery. */
export const toPrefixQuery = (query: string) => (query.match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 12).map(word => `${word}:*`).join(' & ')
