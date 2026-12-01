import http from 'node:http'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { isPublicAddress, readPreview, unfurl } from '../../apps/web/server/utils/unfurl.ts'

let hits = 0
const server = http.createServer((_request, response) => { hits++; response.setHeader('content-type', 'text/html').end('<title>Interne</title>') })
let port: number
beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as { port: number }).port
})
afterAll(() => { server.close() })

it('tells public addresses from internal ones', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'ff02::1', 'localhost', '']) {
    expect(isPublicAddress(address), address).toBe(false)
  }
  for (const address of ['8.8.8.8', '172.32.0.1', '93.184.216.34', '2606:4700::1111', '2a00:1450::1']) expect(isPublicAddress(address), address).toBe(true)
})

it('never reaches an internal address', async () => {
  for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, 'http://127.0.0.1/', 'http://localhost/', 'http://[::1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::ffff:127.0.0.1]/', 'http://user@127.0.0.1/', 'ftp://127.0.0.1/']) {
    expect(await unfurl(new URL(url)), url).toBeNull()
  }
  expect(hits).toBe(0)
})

it('reads the title and description, decoded and bounded', () => {
  expect(readPreview(`<head><title>T</title><meta property="og:title" content="L&#39;été &amp; l&#x27;hiver"><meta name='description' content='Une  page
    web'></head>`)).toEqual({ title: 'L\'été & l\'hiver', description: 'Une page web' })
  expect(readPreview('<title> Seul </title>')).toEqual({ title: 'Seul', description: '' })
  expect(readPreview(`<title>${'a'.repeat(900)}</title>`).title).toHaveLength(300)
  expect(readPreview('')).toEqual({ title: '', description: '' })
})
