/**
 * Ambient faces for the client services this plugin injects.
 *
 * `ctx.slots` and `ctx.locale` are owned by the running dsh
 * deployment (the `@deepseek-ai/dsh-client-*` web packages), which are not
 * dependencies of this repository. Their `Context` augmentation is restated
 * here so `npm run typecheck` works without the full client install.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ModelChoice, ModelDirectoryFace } from './model/types.ts'
import type {
  SessionListSnapshot,
  WorkspaceListSnapshot,
} from './selection/session-targets.ts'

/** One side-question Session reference; only the lifetime is needed by the tab. */
export interface SessionReferenceFace {
  readonly sessionId: string
  readonly ready: Promise<unknown>
  readonly binding: {
    readonly session: {
      rename(title: string): Promise<
        | { ok: true; value: { title: string; seq: number } }
        | { ok: false; error: { code: string; message: string } }
      >
      prompt(
        content: readonly { readonly type: 'text'; readonly text: string }[],
        mode: 'queue' | 'steer',
        signal?: AbortSignal,
        requestId?: string,
      ): Promise<
        | { ok: true; value: unknown }
        | { ok: false; error: { code: string; message: string } }
      >
    }
  }
  release(): void
}

/** One right-sidebar resource provider. */
export interface ResourceProviderFace {
  protocol: string
  open(
    address: string,
    context: { signal: AbortSignal },
  ): AsyncIterable<{ ok: true; value: unknown }>
}

/** One right-sidebar tab type. */
export interface SidebarRightTabDefinition {
  id: string
  kind: string
  patterns?: readonly string[]
  priority?: string
  keepMounted?: boolean
  canOpen?: (address: string) => boolean
  title: (address: string) => string
}

/** One right-sidebar tab record as captured by the host's tab context menu. */
export interface SidebarTabMenuTarget {
  readonly sessionId: string
  readonly paneId: string
  readonly tab: {
    readonly id: string
    readonly kind: string
    readonly contentId: string
    readonly title?: string
  }
}

/** One action contributed to the host's shared context menu. */
export interface ContextMenuActionFace {
  readonly id: string
  readonly label: string
  readonly icon?: { readonly key: string; readonly src?: string }
  readonly disabled?: boolean
  readonly separatorBefore?: boolean
  readonly run?: () => void | Promise<void>
}

/** A data contribution to the host's tab context menu. */
export interface ContextMenuTabContributionFace {
  readonly id: string
  readonly target: 'tab'
  readonly order: number
  resolve(
    target: SidebarTabMenuTarget,
    signal: AbortSignal,
  ): readonly ContextMenuActionFace[] | Promise<readonly ContextMenuActionFace[]>
}

/** One live slot entry as exposed by the registry inspection surface. */
export interface SlotEntryInspection {
  /** Registered component (memo/forwardRef/plain function). */
  component?: unknown
  /** Discriminating registration options; `key` for keyed slots. */
  options?: { key?: string; priority?: number }
  /** Fiber/registrant name, for diagnostics only. */
  registrant?: string
}

/** Options accepted by `ctx.slots.register` for the slots this plugin uses. */
export interface SlotRegistration {
  name: string
  /** Cell key of a `list` slot entry. */
  id?: string
  /** Cell key of a `keyed` slot entry. */
  key?: string
  order?: number
  priority?: number
  locale?: string
  /** Props this entry contributes at render time; the Host merges them in. */
  inject?: () => Record<string, unknown>
  /**
   * Nested slots this entry owns. The slot core asserts ownership: a
   * `renderSlot(key)` from inside the entry throws `SlotOwnershipError` unless
   * `key` appears here, so a wrapper that wins a cell by `priority` must
   * re-declare whatever the entry it shadows declared.
   */
  children?: Record<string, { kind: 'single' | 'keyed' | 'list' | 'chain'; scope: string }>
  /**
   * Chain-entry routing selector. Entries are tried in ascending order; the
   * first non-null result elects the entry and arrives as its `matched` prop.
   */
  select?: (owner: unknown) => unknown
}

/** One selectable language. */
export interface LocaleDefinition {
  id: string
  /** Display name written in the represented language. */
  label: string
  /** Next language in the per-key fallback chain; absent only for English. */
  fallback?: string
}

/** Shared config-form snapshot for one Host plugin entry. */
export interface ConfigFormSnapshot {
  status: 'loading' | 'ready' | 'unavailable'
  /** Effective value: defaults, patch overlay, and the user's overrides. */
  value?: unknown
  base?: unknown
  user?: unknown
  revision?: number
  writable?: boolean
}

/** Browser-side config store owned by `@deepseek-ai/dsh-client-ui-settings`. */
export interface ConfigFormController {
  getSnapshot(): ConfigFormSnapshot
  subscribe(listener: () => void): () => void
  set(field: string, value: unknown): Promise<boolean>
}

/** One physical key combination a shortcut command can declare. */
export interface ShortcutBinding {
  /** `KeyboardEvent.code` (e.g. `KeyL`). */
  code: string
  secondCode?: string
  /** `primary` expands to Command on macOS and Control elsewhere. */
  modifiers: readonly string[]
}

/** Device profiles a command declares its default for; omitted means unbound. */
export type ShortcutProfile =
  | 'desktop:macos'
  | 'desktop:windows'
  | 'desktop:linux'
  | 'web:macos'
  | 'web:windows'
  | 'web:linux'

export type ShortcutRegion = 'page' | 'editable' | 'terminal'

/** One effective row in the Host's shortcut reference. */
export interface ShortcutCatalogRow {
  id: string
  label: string
  /** Keycap labels for the active binding; empty when the command is unbound. */
  keys: readonly string[]
  /** Non-null when the Host rejects the binding (reserved or unsupported). */
  issue: string | null
  /** Commands currently holding the same binding. */
  conflicts: readonly string[]
}

/** Feature-owned command registered with `ctx.shortcuts`. */
export interface ShortcutCommand {
  id: string
  label: () => string
  aliases?: readonly string[]
  defaults: Partial<Record<ShortcutProfile, ShortcutBinding>>
  regions: readonly ShortcutRegion[]
  /** Modal ids the command may run under; `[]` blocks while a modal is open. */
  modals: readonly string[]
  resolve(context: {
    region: ShortcutRegion
    modal: string | null
    target?: Element
    source?: 'keyboard' | 'menu'
  }):
    | { status: 'handled'; run: () => void }
    | { status: 'blocked'; reason: string }
    | { status: 'pass' }
}

/** Immutable locale state published on every change. */
export interface LocaleSnapshot {
  active: string
  locales: readonly LocaleDefinition[]
  /** Bumped on both locale switches and dictionary registrations. */
  revision: number
}

/** Browser-side locale registry (`@deepseek-ai/dsh-client-locale`). */
export interface LocaleRuntime {
  getLocale(): LocaleSnapshot
  getSnapshot(): LocaleSnapshot
  subscribe(fn: () => void): () => void
  /** The only user preference write entry; unknown ids throw. */
  setLocale(id: string): void
  /** Adds a selectable language whose fallback chain must end at `en`. */
  addLanguage(input: LocaleDefinition): () => void
  /** Typed form: every shipped locale at once. */
  register(ns: string, dicts: Record<string, Record<string, string>>): () => void
  /** Language-pack form: one locale of an externally registered language. */
  register(ns: string, locale: string, dict: Record<string, string>): () => void
  /** Stable per-namespace translate, resolved against the active locale. */
  bind(ns: string): (key: string, params?: Record<string, unknown>) => string
  resolveText(text: unknown): string
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    slots: {
      inject(key: string, callback: () => unknown): () => void
      register(options: SlotRegistration, component: unknown): () => void
      /** All live entries for a key, including entries shadowed by a winner. */
      entries(key: string): ReadonlyArray<SlotEntryInspection>
    }
    locale: LocaleRuntime
    /**
     * Conversation services (`@deepseek-ai/dsh-client-ui-conversation`, dsh
     * 0.2.2+). Optional on purpose: a 0.2.1 host renders the user bubble itself
     * and has no rule registry, so every read is feature-detected.
     */
    uiConversation: {
      /**
       * Pure text rules that split a durable user message into inline nodes.
       * Duplicate ids throw, and the reserved id `text` is rejected — the
       * plugin's rule id is its own namespace.
       */
      /**
       * Gesture handlers that may open the Host's own selection surface, keyed
       * by id. Present from 0.2.2-rc.2; read only, to know whether merging our
       * actions into that surface can work at all.
       */
      interactions?: {
        /** Ids of every registered handler (`message-quotes` holds `quote`). */
        getSnapshot(): readonly string[]
      }
      userText: {
        register(rule: {
          id: string
          order: number
          match(
            text: string,
            from: number,
            context: { read(key: string): unknown },
          ): { id: string; start: number; end: number; data: unknown } | undefined
        }): () => void
        getSnapshot(): number
        subscribe(listener: () => void): () => void
      }
    }
    configForms: {
      /** Host config form keyed by the Loader row id, not the package name. */
      get(entryId: string): ConfigFormController
      /** Runs `register` while any listed namespace is served; returns a disposer. */
      whileServed(
        namespaces: readonly string[],
        register: (served: ReadonlySet<string>) => () => void,
      ): () => void
      /** Shared describe mirror; introspection/debug surface. */
      describe(): unknown
    }
    shortcuts: {
      /** Registers one command for the current plugin scope; throws on conflicts. */
      register(command: ShortcutCommand): () => void
      /** Effective bindings for every registered command in this window. */
      catalog: {
        getSnapshot(): readonly ShortcutCatalogRow[]
        subscribe(listener: () => void): () => void
      }
    }
    /** Typed Remote mount (`@deepseek-ai/dsh-api-gateway`, client face). */
    remote: {
      $mount(contribution: unknown): Promise<() => Promise<void>>
    }
    /** Right-sidebar resource registry. */
    resources: {
      register(provider: ResourceProviderFace): () => void
    }
    /** Right-sidebar tab types. */
    sidebarRightTabs: {
      register(definition: SidebarRightTabDefinition): () => void
    }
    /** Right sidebar controller (`@deepseek-ai/dsh-client-ui-sidebar-right`). */
    sidebarRight: {
      openResource(address: string, options?: { kind?: string }): void
      /** Active tab in the focused pane of the current Session's panel. */
      active(): { readonly id: string } | undefined
    }
    /** Host context menus (`@deepseek-ai/dsh-client-ui-context-menu`). */
    contextMenus: {
      register(contribution: ContextMenuTabContributionFace): () => void
    }
    /**
     * Host plugin panel navigation (`@deepseek-ai/dsh-client-ui-plugin-manager`).
     *
     * `openBundle()` lands on the package page, which is where this plugin's
     * `plugins.bundle.config` section renders — the settings page's own entry
     * point. Absent on a shell without the plugin manager.
     */
    pluginNavigation: {
      openList(): void
      openBundle(packageName: string): void
    }
    /**
     * Client session controller (`@deepseek-ai/dsh-client-ui-session`).
     *
     * `create()` mints a session and publishes a catalog row without
     * navigating, which is what makes "put into a new session" possible
     * without leaving the source page. Older hosts may lack it; callers feature
     * detect and hide the handoff entry when it is absent.
     */
    sessions: {
      list: {
        getSnapshot(): SessionListSnapshot
        subscribe?(listener: () => void): () => void
      }
      create(request: { workspaceId?: string; cwd?: string; sessionId?: string }): Promise<string>
      /** Fork an ordinary Session from the latest completed-turn prefix. */
      fork(options: {
        sessionId: string
        atSeq?: number
        allowMigration?: boolean
        increaseTitle?: boolean
        onCreated?: (sessionId: string) => void
      }): Promise<string>
      /** Retain one Session binding for the lifetime of the returned reference. */
      retain(
        id: string,
        options: { source: string; signal?: AbortSignal },
      ): SessionReferenceFace
    }
    /** Workspace catalog (`@deepseek-ai/dsh-client-ui-workspace`). */
    workspaces: {
      list: {
        getSnapshot(): WorkspaceListSnapshot
        subscribe?(listener: () => void): () => void
      }
    }
    /** Main-view navigation (`@deepseek-ai/dsh-client-ui-workspace`). */
    uiWorkspace: {
      openSession(sessionId: string): void
      archiveSession(sessionId: string, options?: { stopActivity?: boolean }): Promise<void>
      unarchiveSession(sessionId: string): Promise<void>
    }
    /**
     * Model catalog controller (`@deepseek-ai/dsh-client-ui-model-selection`).
     * Only the read face is used: the picker never switches the session route.
     */
    modelDirectories: {
      directoryFor(sessionId: string): ModelDirectoryFace & {
        select(selection: ModelChoice): Promise<
          | { ok: true; value: unknown }
          | { ok: false; error: { code: string; message: string } }
        >
      }
    }
  }
}
