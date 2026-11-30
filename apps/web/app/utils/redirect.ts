/** Only same-site paths: `//host` and `/\host` would leave the app. */
export const safeRedirect = (value: unknown): string =>
  typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : '/'
