import { expect, test } from 'vitest'
import { isLoopback, readAddress, readAddresses } from './server.ts'

test('同一个地址只有一种写法', () => {
  for (const [typed, origin] of [
    ['https://sync.example.com', 'https://sync.example.com'],
    ['  https://sync.example.com/  ', 'https://sync.example.com'],
    ['HTTPS://Sync.Example.COM:443/', 'https://sync.example.com'],
    ['https://sync.example.com:8443', 'https://sync.example.com:8443'],
    ['https://192.168.1.5:8443/', 'https://192.168.1.5:8443'],
    ['https://[2001:DB8::1]/', 'https://[2001:db8::1]'],
  ] as const)
    expect(readAddress(typed), typed).toEqual({ origin })
  // 混进了看起来一样的别的文字：显示出来的是真的域名，不会冒充
  expect(readAddress('https://\u0435xample.com').origin).toMatch(/^https:\/\/xn--/)
})
test('说得出是哪里不对', () => {
  for (const [typed, trouble] of [
    ['   ', 'empty'],
    ['sync.example.com', 'scheme'],
    ['sync.example.com:8443', 'scheme'],
    ['http://sync.example.com', 'scheme'],
    ['http://localhost:5182', 'scheme'],
    ['ftp://sync.example.com', 'scheme'],
    ['wss://sync.example.com', 'scheme'],
    ['javascript:alert(1)', 'scheme'],
    ['https:\\\\sync.example.com', 'scheme'],
    ['https://yui:secret@sync.example.com', 'more'],
    ['https://trusted.example.com@evil.example', 'more'],
    ['https://sync.example.com/api', 'more'],
    ['https://sync.example.com//', 'more'],
    ['https://sync.example.com/a/..', 'more'],
    ['https://sync.example.com/?', 'more'],
    ['https://sync.example.com?token=1', 'more'],
    ['https://sync.example.com/#code', 'more'],
    ['https://sync.example.com\\evil', 'more'],
    ['https://sync.exa mple.com', 'more'],
    ['https://', 'host'],
    ['https://sync.example.com:99999', 'host'],
    ['https://*.example.com', 'host'],
    ['https://*', 'host'],
    ['https://sync.example.com.', 'host'],
    [`https://${'a'.repeat(260)}.com`, 'host'],
  ] as const)
    expect(readAddress(typed), typed).toEqual({ trouble })
})
test('http 只有明说在本机时才收，而且只收本机的', () => {
  expect(readAddress('http://localhost:5182/', true)).toEqual({ origin: 'http://localhost:5182' })
  expect(readAddress('http://127.0.0.1:5182', true)).toEqual({ origin: 'http://127.0.0.1:5182' })
  expect(readAddress('http://[::1]:5182', true)).toEqual({ origin: 'http://[::1]:5182' })
  for (const other of ['http://sync.example.com', 'http://localhost.example.com', 'http://127.0.0.1.example.com', 'http://192.168.1.5']) expect(readAddress(other, true), other).toEqual({ trouble: 'scheme' })
  expect(isLoopback('localhost')).toBe(true)
  expect(isLoopback('localhost.example.com')).toBe(false)
})
test('几个地址有一个不对就都不收', () => {
  expect(readAddresses('', false)).toEqual([])
  expect(readAddresses(' https://a.example.com/, https://b.example.com https://a.example.com', false)).toEqual(['https://a.example.com', 'https://b.example.com'])
  for (const bad of ['*', 'https://*.example.com', 'https://a.example.com,null', 'https://a.example.com,http://b.example.com']) expect(readAddresses(bad, false), bad).toBeNull()
})
