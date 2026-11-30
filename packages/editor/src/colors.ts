/** Color tokens: documents store the token, never the hex value. */
export const COLOR_TOKENS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'] as const
export type ColorToken = (typeof COLOR_TOKENS)[number]
export const isColorToken = (value: unknown): value is ColorToken => (COLOR_TOKENS as readonly unknown[]).includes(value)
