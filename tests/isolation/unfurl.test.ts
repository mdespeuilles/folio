import http from 'node:http'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { downloadPublic, type Guard, isPublicAddress, readPreview, unfurl } from '../../apps/web/server/utils/unfurl.ts'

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

it('downloads a file: its name, its type, its limit, its redirections', async () => {
  const site = http.createServer((request, response) => {
    if (request.url === '/moved') response.writeHead(302, { location: '/d/%C3%A9t%C3%A9.png' }).end()
    else if (request.url === '/loop') response.writeHead(302, { location: '/loop' }).end()
    else if (request.url === '/inside') response.writeHead(302, { location: 'http://10.0.0.1/' }).end()
    else if (request.url === '/cut') { response.writeHead(200, { 'content-length': '100' }); response.write('abc', () => response.destroy()) }
    else if (request.url === '/named') response.writeHead(200, { 'content-disposition': 'attachment; filename="rapport.pdf"' }).end('abc')
    else if (request.url === '/missing') response.writeHead(404).end('abc')
    else response.writeHead(200, { 'content-type': 'image/PNG; charset=x' }).end('abcdef')
  })
  await new Promise<void>(resolve => site.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(site.address() as { port: number }).port}`
  const guard: Guard = { address: address => address === '127.0.0.1', url: () => true }
  const read = (path: string, max = 100) => downloadPublic(new URL(path, origin), max, guard)
  try {
    expect(await read('/moved')).toEqual({ body: Buffer.from('abcdef'), mime: 'image/png', filename: 'été.png' })
    expect(await read('/named')).toMatchObject({ filename: 'rapport.pdf', mime: '' })
    expect(await read('/a.png', 6)).toMatchObject({ filename: 'a.png' })
    expect(await read('/a.png', 5)).toBe('too_large')
    for (const path of ['/loop', '/inside', '/cut', '/missing']) expect(await read(path), path).toBeNull()
    // With the guard used for real.
    expect(await downloadPublic(new URL('/a.png', origin), 100)).toBeNull()
  }
  finally { site.close() }
})
