/**
 * Resource contract of dsh 0.3's experimental sidechat plugin.
 *
 * The official plugin owns the `sidechat` tab kind and its resource provider;
 * this plugin only builds the address to open after calling the official
 * `sidechat.fork` Remote. Kept in one module so the producer cannot drift from
 * tests and host-contract notes.
 */

export const SIDECHAT_KIND = 'sidechat'
export const SIDECHAT_ADDRESS_PREFIX = 'dsh-resource://sidechat/session/'

export function sidechatAddress(sessionId: string): string {
  return `${SIDECHAT_ADDRESS_PREFIX}${encodeURIComponent(sessionId)}`
}
