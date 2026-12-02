/** Minimal signed-in HTTP client for the API. */
export class ApiClient {
  #cookie = ''
  user!: { id: string }
  team!: { id: string, slug: string }
  baseUrl: string
  constructor(baseUrl: string) { this.baseUrl = baseUrl }

  /** The response itself, unread: for streams. */
  raw(method: string, path: string, body?: unknown): Promise<Response> {
    return fetch(this.baseUrl + path, {
      method, redirect: 'manual',
      headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(this.#cookie && { cookie: this.#cookie }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  async request(method: string, path: string, body?: unknown): Promise<{ status: number, data: any, headers: Headers }> {
    const response = await this.raw(method, path, body)
    const cookie = response.headers.getSetCookie().find(c => c.startsWith('folio-session='))
    if (cookie) this.#cookie = cookie.split(';')[0]!
    const text = await response.text()
    let data: unknown = text
    try { data = JSON.parse(text) }
    catch { /* not JSON */ }
    return { status: response.status, data, headers: response.headers }
  }

  static async register(baseUrl: string, name: string): Promise<ApiClient> {
    const client = new ApiClient(baseUrl)
    const { status, data } = await client.request('POST', '/api/auth/register', {
      email: `${name}-${crypto.randomUUID()}@example.test`, name, password: 'correct horse battery', locale: 'fr', teamName: `Espace ${name}`,
    })
    if (status !== 200) throw new Error(`register failed: ${status}`)
    client.user = data.user
    client.team = data.team
    return client
  }

  api(path: string) { return `/api/t/${this.team.slug}${path}` }
}
