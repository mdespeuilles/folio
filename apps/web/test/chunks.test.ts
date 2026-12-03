import { describe, expect, it } from 'vitest'
import { chunkText, MAX_CHUNKS } from '../server/utils/chunks.ts'

describe('chunkText', () => {
  it('groups whole lines up to the size', () => {
    expect(chunkText('T', 'un\ndeux\n\n  trois  ', 9)).toEqual(['un\ndeux', 'trois'])
    expect(chunkText('T', 'court')).toEqual(['court'])
  })
  it('cuts a long line at sentence ends, then at spaces', () => {
    const chunks = chunkText('T', 'Une phrase assez longue. Une autre phrase longue.', 30)
    expect(chunks).toEqual(['Une phrase assez longue.', 'Une autre phrase longue.'])
    expect(chunkText('T', 'aaaa bbbb cccc dddd', 10)).toEqual(['aaaa bbbb', 'cccc dddd'])
    expect(chunkText('T', 'x'.repeat(25), 10)).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)])
    for (const chunk of chunkText('T', 'mot '.repeat(2000))) expect(chunk.length).toBeLessThanOrEqual(1000)
  })
  it('falls back on the title, and gives nothing for a blank page', () => {
    expect(chunkText(' Chaudière ', '\n \n')).toEqual(['Chaudière'])
    expect(chunkText('', '')).toEqual([])
  })
  it('stops after the last passage kept', () => {
    expect(chunkText('T', 'ligne\n'.repeat(5000), 10)).toHaveLength(MAX_CHUNKS)
  })
})
