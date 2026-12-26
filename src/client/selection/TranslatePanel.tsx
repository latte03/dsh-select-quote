/**
 * Translation panel shared by the transient popover, the touch sheet and the
 * pinned fixed window. Paint-only: streaming, aborting and persistence stay in
 * `useTranslatePopover`; this file owns markup, ARIA and header drag wiring.
 */

import {
  useEffect,
  useRef,
  type PointerEventHandler,
  type ReactNode,
} from 'react'
import { t } from '../i18n.ts'
import { A, cx, styles } from '../styles.ts'
import { LANGUAGE_LABELS, TRANSLATE_LANGUAGES } from '../translate.ts'
import { LucideIcon } from '../ui/icons.tsx'
import { LanguageMenu } from './LanguageMenu.tsx'
import type { TranslationActions } from './translation-view.ts'

const LANGUAGE_OPTIONS = TRANSLATE_LANGUAGES.map((code) => ({
  value: code,
  label: LANGUAGE_LABELS[code],
}))

export interface TranslateHeaderHandlers {
  readonly onPointerDown?: PointerEventHandler<HTMLDivElement>
  readonly onPointerMove?: PointerEventHandler<HTMLDivElement>
  readonly onPointerUp?: PointerEventHandler<HTMLDivElement>
  readonly onPointerCancel?: PointerEventHandler<HTMLDivElement>
  readonly onLostPointerCapture?: PointerEventHandler<HTMLDivElement>
}

/** One-line reminder of what is being translated; the full text stays selected. */
export function TranslateQuote({ text }: { text: string }): ReactNode {
  return (
    <div
      className={styles.translateQuote}
      title={text}
      dir="auto"
      data-dsq-selectable="true"
    >
      {text}
    </div>
  )
}

/** Agent-progress cells: a 3×3 grid pulsing in a diagonal sweep. */
const PROGRESS_DELAYS = [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.84, 0.98, 1.12]

function ProgressGrid(): ReactNode {
  return (
    <span className={styles.progressGrid} aria-hidden="true">
      {PROGRESS_DELAYS.map((delay, index) => (
        <span
          key={index}
          className={styles.progressCell}
          style={{ animationDelay: `${delay}s` }}
        />
      ))}
    </span>
  )
}

export function TranslatePanel({
  translate,
  touch = false,
  quote,
  headerHandlers,
}: {
  translate: TranslationActions
  touch?: boolean
  /** The referenced passage, painted between the mode row and the result. */
  quote?: ReactNode
  /** Present on the pinned window: the header doubles as its drag handle. */
  headerHandlers?: TranslateHeaderHandlers
}): ReactNode {
  const { state } = translate
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const reasoning = state.reasoning?.trim() ?? ''
  const liveReasoning =
    state.status === 'pending' && state.text === undefined && reasoning.length > 0
  // Follow the growing text until it reaches the body's own scroll cap.
  useEffect(() => {
    if (state.status !== 'pending') return
    const body = bodyRef.current
    if (body !== null) body.scrollTop = body.scrollHeight
  }, [state.status, state.text, state.reasoning])
  const message =
    state.status === 'pending'
      ? state.thinking
        ? t('translate.thinking')
        : t('translate.pending')
      : state.status === 'tooLong'
        ? t('translate.tooLong')
        : state.status === 'unavailable'
          ? t('translate.unavailable')
          : state.status === 'error'
            ? t('translate.failed')
            : state.status === 'stopped'
              ? t('translate.stopped')
              : null
  const failed = state.status === 'error' || state.status === 'stopped'
  const pinLabel = translate.pinned === true ? t('translate.unpin') : t('translate.pin')

  return (
    <>
      <div
        className={cx(A.row, styles.translateHead)}
        data-dsq-drag-handle={headerHandlers === undefined ? undefined : 'true'}
        {...headerHandlers}
      >
        <span className={styles.translateTargetLabel}>{t('translate.target')}</span>
        <LanguageMenu
          value={translate.target}
          options={LANGUAGE_OPTIONS}
          ariaLabel={t('translate.target')}
          onChange={translate.onTarget}
        />
        <span className={A.grow} />
        {touch ? null : (
          <>
            {translate.onPin === undefined ? null : (
              <button
                type="button"
                className={cx(A.plain, A.gridMid, styles.translatePin)}
                aria-label={pinLabel}
                aria-pressed={translate.pinned === undefined ? undefined : translate.pinned}
                title={pinLabel}
                onClick={translate.onPin}
              >
                <LucideIcon name="pin" size={16} />
              </button>
            )}
            <button
              type="button"
              className={cx(A.plain, A.gridMid, styles.translateClose)}
              aria-label={t('common.close')}
              onClick={translate.onClose}
            >
              <LucideIcon name="x" size={16} />
            </button>
          </>
        )}
      </div>
      {quote}
      <div
        ref={bodyRef}
        className={cx(A.col, styles.translateBody)}
        data-dsq-selectable="true"
        aria-live={state.status === 'done' || failed ? 'polite' : 'off'}
        aria-busy={state.status === 'pending'}
      >
        {reasoning.length > 0 && !liveReasoning ? (
          <details className={styles.translateReasoning}>
            <summary className={styles.translateReasoningSummary}>
              <LucideIcon
                name="chevron-right"
                size={12}
                className={styles.translateReasoningChevron}
              />
              <span>{t('translate.reasoning')}</span>
            </summary>
            <div className={styles.translateReasoningText}>{reasoning}</div>
          </details>
        ) : null}
        {state.text !== undefined ? (
          <div className={styles.translateText} dir="auto">
            {state.text}
            {state.status === 'pending' ? (
              <span className={styles.translateCaret} aria-hidden="true" />
            ) : null}
          </div>
        ) : null}
        {state.status === 'pending' && state.text === undefined ? (
          <div
            className={cx(A.row, styles.translateHint, styles.translateLoading)}
            role="status"
          >
            <ProgressGrid />
            <span className={styles.translateShimmer}>{message}</span>
          </div>
        ) : state.status === 'tooLong' ||
          state.status === 'unavailable' ||
          failed ? (
          <>
            <div className={styles.translateHint} role="status">
              {message}
            </div>
            {state.status === 'error' && state.error ? (
              <div className={styles.translateError} title={state.error}>
                {state.error}
              </div>
            ) : null}
          </>
        ) : null}
        {liveReasoning ? (
          <div className={cx(styles.translateReasoningText, styles.translateReasoningLive)}>
            {reasoning}
            <span className={styles.translateCaret} aria-hidden="true" />
          </div>
        ) : null}
      </div>
      <div className={cx(A.row, styles.translateActions)}>
        {state.status === 'done' ? (
          <button
            type="button"
            className={cx(A.plain, A.gridMid, styles.translateCopy)}
            aria-label={translate.copied ? t('translate.copied') : t('translate.copy')}
            title={translate.copied ? t('translate.copied') : t('translate.copy')}
            data-copied={translate.copied ? 'true' : undefined}
            onClick={translate.onCopy}
          >
            <LucideIcon name={translate.copied ? 'check' : 'copy'} size={16} />
          </button>
        ) : state.status === 'pending' ? (
          <button
            type="button"
            className={cx(A.plain, A.inlineRow, styles.button)}
            onClick={translate.onStop}
          >
            {t('translate.stop')}
          </button>
        ) : failed ? (
          <button
            type="button"
            className={cx(A.plain, A.inlineRow, styles.button, styles.buttonAddComment)}
            onClick={translate.onRetry}
          >
            {t('translate.retry')}
          </button>
        ) : null}
      </div>
    </>
  )
}
