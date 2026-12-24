import { isLocalAddress } from '@yuibook/shared'

/** 登记的应用从哪里来、同意以后跳到哪里 */

const GOOGLE = ['oauth-redirect.googleusercontent.com', 'oauth-redirect-sandbox.googleusercontent.com', 'oauth-redirect-test.googleusercontent.com']
/** 谁都能来登记，所以只收跳到这几处的。2026-12-24 三家的文档 */
const KNOWN = ['claude.ai', 'claude.com', 'chatgpt.com', ...GOOGLE]
const COMPANY: Record<string, string> = { 'claude.ai': 'Anthropic', 'claude.com': 'Anthropic', 'chatgpt.com': 'OpenAI', ...Object.fromEntries(GOOGLE.map((site) => [site, 'Google'])) }

const read = (address: string | null | undefined): URL | null => (address && URL.canParse(address) ? new URL(address) : null)
const known = (site: string | null, more: readonly string[]): boolean => site !== null && [...KNOWN, ...more].includes(site)
export const siteOf = (address: string | null | undefined): string | null => read(address)?.hostname ?? null

/** 应用拿自己的网址当编号时，也只认这几家：不然谁都能做一个叫 Claude 的，骗用户点允许 */
export const mayAsk = (clientId: string, more: readonly string[]): boolean => !/^https?:/i.test(clientId) || (clientId.startsWith('https:') && known(siteOf(clientId), more))

export function mayRegister(redirect: string, more: readonly string[]): boolean {
  const url = read(redirect)
  if (!url || url.username || url.password) return false
  if (isLocalAddress(redirect)) return url.protocol === 'http:'
  return url.protocol === 'https:' && url.port === '' && known(url.hostname, more)
}
/** 看跳到哪里；跳到自己电脑的，看应用的编号是哪个网站的 */
export const companyOf = (redirect: string, clientId: string): string | null => {
  const site = isLocalAddress(redirect) ? siteOf(clientId) : siteOf(redirect)
  return site && (COMPANY[site] ?? site)
}
/** Google 要求一直用同一把刷新令牌，换了新的它不收 */
export const keepsToken = (redirects: readonly string[]): boolean => redirects.some((r) => GOOGLE.includes(siteOf(r) ?? ''))
