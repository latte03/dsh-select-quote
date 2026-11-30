import type { Context, Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { SelectQuoteSideForkRetention } from './side-fork-retention-service.ts'
import { SelectQuoteTranslate } from './translate-service.ts'
import { PACKAGE_NAME } from './shared/identity.ts'

/**
 * Node half of dsh-select-quote. The product surface is the browser client
 * module (`./client`); this entry keeps the package mounted in the Loader so
 * Host can discover `dsh.client`, and carries the config schema the settings
 * page edits.
 *
 * Every field is volatile: only volatile fields are mirrored into the settings
 * schema and applied live. The browser half never receives this object — it
 * reads the same values through `ctx.configForms` (see `client/config.ts`).
 */
export interface Config {
  triggerMode: Volatile<'auto' | 'contextmenu' | 'both'>
  toolbarPlacement: Volatile<'above' | 'below'>
  /** Our actions ride inside the Host's selection surface (see `client/config.ts`). */
  mergeHostSurface: Volatile<boolean>
  shortcut: Volatile<boolean>
  showCopy: Volatile<boolean>
  showTranslate: Volatile<boolean>
  showAskInSide: Volatile<boolean>
  showAnnotate: Volatile<boolean>
  /** Button labels; off leaves icons only. */
  showButtonText: Volatile<boolean>
  /** Annotation-card count motion: still, the subtle rise, or a dot matrix. */
  countAnimation: Volatile<'none' | 'subtle' | 'dots'>
  /** Composer annotation appearance: our card or Host-like inline quotes. */
  annotationStyle: Volatile<'card' | 'quote'>
  sideTaskMode: Volatile<'separate' | 'reuse'>
  /** Days before an archived, unkept side fork is deleted; 0 disables cleanup. */
  sideForkRetentionDays: Volatile<number>
  translateTarget: Volatile<'auto' | 'zh' | 'en' | 'ja' | 'es' | 'fr' | 'de' | 'ru' | 'pt'>
  translateHideSameLanguage: Volatile<boolean>
  translateProvider: Volatile<string>
  translateModel: Volatile<string>
  /** Empty keeps the built-in prefer-off policy; any other value is used verbatim. */
  translateReasoningEffort: Volatile<string>
  translatePrompt: Volatile<string>
}

export const Config = z.object({
  triggerMode: z.union(['auto', 'contextmenu', 'both']).default('auto').volatile(),
  toolbarPlacement: z.union(['above', 'below']).default('below').volatile(),
  // The merged surface takes over the Host's `quote` cell, so its own quote
  // button becomes ours to render; off keeps the Host pill exactly as shipped.
  // On by default: the Host ships its own quote entry, and two pills over one
  // selection overlap each other (issue #10). Turn it off to get our own bar
  // back, which is the only surface a Host without that slot can show.
  mergeHostSurface: z.boolean().default(true).volatile(),
  shortcut: z.boolean().default(false).volatile(),
  showCopy: z.boolean().default(true).volatile(),
  showTranslate: z.boolean().default(true).volatile(),
  showAskInSide: z.boolean().default(true).volatile(),
  showAnnotate: z.boolean().default(true).volatile(),
  showButtonText: z.boolean().default(true).volatile(),
  // Easter-egg tier: `dots` is the only mode that can carry the running whale,
  // so it sits alone in its own settings tab (see settingsGroups.ts).
  countAnimation: z.union(['none', 'subtle', 'dots']).default('subtle').volatile(),
  annotationStyle: z.union(['card', 'quote']).default('card').volatile(),
  sideTaskMode: z.union(['separate', 'reuse']).default('separate').volatile(),
  // The client sends the cutoff only after its form reports ready, so a host
  // that still runs this schema never gets a cleanup request it did not ask for.
  sideForkRetentionDays: z.natural().max(3650).default(30).volatile(),
  translateTarget: z
    .union(['auto', 'zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt'])
    .default('auto')
    .volatile(),
  translateHideSameLanguage: z.boolean().default(false).volatile(),
  translateProvider: z.string().default('').volatile(),
  translateModel: z.string().default('').volatile(),
  translateReasoningEffort: z.string().default('').volatile(),
  translatePrompt: z.string().default('').volatile(),
})

export const name = PACKAGE_NAME

export function apply(ctx: Context, _config: Config): void {
  // Translation calls the provider directly; no subagent, no conversation
  // context. A shell without `llm` simply never publishes the button's bridge.
  ctx.inject(['llm'], (scope) => {
    new SelectQuoteTranslate(scope)
  })
  // The browser chooses candidates from its own archive ledger; this service
  // only executes the Host-validated deletion it is asked for.
  ctx.inject(['sessionPersistence', 'workspaceRegistry'], (scope) => {
    new SelectQuoteSideForkRetention(scope)
  })
}
