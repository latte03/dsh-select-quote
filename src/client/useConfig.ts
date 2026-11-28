import { useSyncExternalStore } from 'react'
import { getConfig, subscribeConfig, type SelectQuoteConfig } from './config.ts'

/** Read the shared Host-backed config and re-render on every normalized change. */
export function useConfig(): SelectQuoteConfig {
  return useSyncExternalStore(subscribeConfig, getConfig, getConfig)
}
