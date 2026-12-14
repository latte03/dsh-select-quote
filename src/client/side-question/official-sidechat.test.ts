import { describe, expect, it } from 'vitest'
import {
  SIDECHAT_ADDRESS_PREFIX,
  SIDECHAT_KIND,
  sidechatAddress,
} from './official-sidechat.ts'

describe('official sidechat resource contract', () => {
  it('uses the official tab kind and resource prefix', () => {
    expect(SIDECHAT_KIND).toBe('sidechat')
    expect(SIDECHAT_ADDRESS_PREFIX).toBe('dsh-resource://sidechat/session/')
  })

  it('encodes the child session id in the address', () => {
    expect(sidechatAddress('session-child')).toBe('dsh-resource://sidechat/session/session-child')
    expect(sidechatAddress('a/b?c')).toBe(
      `dsh-resource://sidechat/session/${encodeURIComponent('a/b?c')}`,
    )
  })
})
