/** `start` of a block tokenizer. marked calls it with its source minus one character: only a real line break counts as a line start. */
export const lineStart = (pattern: RegExp) => {
  const rule = new RegExp(`\\n(?=${pattern.source})`, pattern.flags)
  return (src: string): number => {
    const index = src.search(rule)
    return index < 0 ? -1 : index + 1
  }
}
