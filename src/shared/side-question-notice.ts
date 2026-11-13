/**
 * The durable notice that tells the main conversation a side child exists.
 *
 * The Host reports a child's settlement to its parent only for activations
 * created with `delivery: "parent"`. The side task deliberately uses
 * `"caller"` — the answer belongs to the sidebar — so the main agent would
 * never learn that a child was created at all. This notice is the plugin's own
 * statement of that fact: a user-role message in the `notice` context form,
 * which the transcript folds into one collapsed line instead of painting a
 * human bubble (`@deepseek-ai/dsh-llm` `ContextForm`). Message sources are
 * merge-extensible there and an unknown `kind` still renders, so nothing has to
 * be imported from the Host at runtime.
 */

import { randomUUID } from 'node:crypto'

/** Producer namespace; the transcript shows it as the row's producer label. */
export const SIDE_QUESTION_NOTICE_KIND = 'select-quote-side-question'

/**
 * Longest `summary` written here. The Host bounds a `notice` summary to 120
 * characters (`CONTEXT_SUMMARY_MAX_CHARS`) and spends one on its own ellipsis,
 * so this budget leaves room for ours and never trips that bound.
 */
export const NOTICE_SUMMARY_MAX_CHARS = 119

/** Source recorded on the notice; every field survives the session log. */
export interface SideQuestionNoticeSource {
  readonly kind: typeof SIDE_QUESTION_NOTICE_KIND
  readonly form: 'notice'
  /** One-line account the collapsed transcript row shows. */
  readonly summary: string
  /** Child session this notice is about; unread by the Host, kept for audits. */
  readonly childId: string
}

/** The message handed to `agent.inject()`; structurally a Host `UserMessage`. */
export interface SideQuestionNotice {
  readonly id: string
  readonly role: 'user'
  readonly content: readonly { readonly type: 'text'; readonly text: string }[]
  readonly source: SideQuestionNoticeSource
}

/**
 * Bound one line to the notice budget, marking the cut.
 * @param text - the producer's account, of any length.
 * @returns the account, ellipsized when it exceeds the budget.
 */
export function boundNoticeSummary(text: string): string {
  return text.length <= NOTICE_SUMMARY_MAX_CHARS
    ? text
    : `${text.slice(0, NOTICE_SUMMARY_MAX_CHARS - 1)}…`
}

/**
 * Model-facing text. It must say that this conversation gets nothing back:
 * otherwise the parent reads the notice as work running on its own behalf.
 * @param childId - durable child session id.
 * @param label - the child's display name, as the sidebar tab and the parent
 *   catalog show it.
 * @returns the notice body.
 */
function noticeText(childId: string, label: string): string {
  return [
    `The user asked a side question in a separate child session ${childId} (label: "${label}").`,
    'It runs in the right sidebar: this conversation receives neither its transcript nor its answer,',
    'and it will not report back here on its own.',
  ].join(' ')
}

/**
 * Build the creation notice for one side child.
 * @param input.childId - durable child session id the notice is about.
 * @param input.label - display label shared with the sidebar tab and catalog.
 * @param input.newId - message identity factory; tests pin it, the Host mints a
 *   fresh identity for every notice otherwise.
 * @returns a plain, JSON-serializable user message ready for `inject()`.
 */
export function sideQuestionNotice(input: {
  readonly childId: string
  readonly label: string
  readonly newId?: () => string
}): SideQuestionNotice {
  const newId = input.newId ?? randomUUID
  return {
    id: newId(),
    role: 'user',
    content: [{ type: 'text', text: noticeText(input.childId, input.label) }],
    source: {
      kind: SIDE_QUESTION_NOTICE_KIND,
      form: 'notice',
      summary: boundNoticeSummary(input.label),
      childId: input.childId,
    },
  }
}