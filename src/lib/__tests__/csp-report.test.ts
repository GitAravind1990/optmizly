import { expect, it, vi } from 'vitest'
import { POST } from '@/app/api/csp-report/route'
it('names what was blocked, in both report formats', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const send = (b: unknown) => POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify(b) }) as never)
  await send([{ type: 'csp-violation', body: { blockedURL: 'https://a.test/p', effectiveDirective: 'img-src' } }])
  await send({ 'csp-report': { 'blocked-uri': 'https://b.test', 'violated-directive': 'connect-src' } })
  expect((await send('nonsense')).status).toBe(204)
  expect(log.mock.calls[0][1]).toContain('https://a.test/p')
  expect(log.mock.calls[1][1]).toContain('https://b.test')
})
