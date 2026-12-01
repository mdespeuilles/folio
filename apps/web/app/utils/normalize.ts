/** For accent-insensitive comparisons. */
export const normalizeText = (text: string) => text.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()
