/**
 * Layer 3 — the body-level transient notice (`.dsq_toast`).
 *
 * One system-style banner at the top centre, portal-mounted on `document.body`
 * so the transcript's clipping and the sticky composer cannot reach it. The
 * surface, ink, action colour and shadow come from the same host tokens as the
 * official Toast; the component itself is local because host client packages
 * must not be imported. The in-surface `.dsq_status` is a different thing on
 * purpose: that one sits where the user is already looking, this one covers the
 * case where the surface itself went away.
 */

export const TOAST_CSS = `
.dsq_toast {
  position: fixed;
  top: 40px;
  left: 50%;
  z-index: 1100;
  display: flex;
  align-items: center;
  gap: 10px;
  width: max-content;
  max-width: min(640px, calc(100vw - 48px));
  padding: 12px 16px;
  border: 0;
  border-radius: var(--dsq-radius-lg);
  background: var(--dsq-toast-bg);
  color: var(--dsq-toast-fg);
  font-size: 14px;
  line-height: 22px;
  box-shadow: var(--dsq-toast-shadow);
  transform: translateX(-50%);
  /* Entrance rises into place. Motion never touches opacity: the rule exists
     for frosted surfaces, and keeping it here means this component can move
     into one without relearning the constraint. */
  animation: dsq-toast-rise 140ms cubic-bezier(0.2, 0.8, 0.2, 1);
  /* A body-level block would swallow the next selection: only the action
     button opts back into the pointer. */
  pointer-events: none;
  overflow: hidden;
  will-change: transform, clip-path;
}

/* The hold made visible: the bar drains exactly while the notice is still. */
.dsq_toast::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 3px;
  height: 1.5px;
  border-radius: 1px;
  background: color-mix(in srgb, currentColor 20%, transparent);
  transform-origin: left center;
  animation: dsq-toast-progress var(--dsq-toast-hold, 3000ms) linear forwards;
}

/* Exit: collapse upward into its own edge. No opacity, no reflow of anything
   underneath (the pill is fixed), and the duration matches TOAST_EXIT_MS in
   ui/toast/timing.ts — verify-bundle asserts the pair. */
.dsq_toast[data-leaving='true'] {
  transform: translateX(-50%) translateY(-2px) scale(0.98);
  clip-path: inset(0 0 100% 0 round 10px);
  transition:
    transform 220ms cubic-bezier(0.4, 0, 1, 1),
    clip-path 220ms cubic-bezier(0.4, 0, 1, 1);
}

@keyframes dsq-toast-rise {
  from {
    transform: translateX(-50%) translateY(-6px);
  }
  to {
    transform: translateX(-50%) translateY(0);
  }
}

@keyframes dsq-toast-progress {
  from {
    transform: scaleX(1);
  }
  to {
    transform: scaleX(0);
  }
}

.dsq_toastIcon {
  flex: none;
  display: inline-flex;
  color: var(--dsq-label-2);
}

.dsq_toastIcon[data-tone='success'] {
  color: var(--dsq-success);
}

.dsq_toastIcon[data-tone='error'] {
  color: var(--dsq-danger);
}

.dsq_toastIcon[data-tone='warning'] {
  color: var(--dsq-warn);
}

.dsq_toastText {
  min-width: 0;
  overflow-wrap: anywhere;
}

.dsq_toastAction {
  margin-inline: 3px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--dsq-toast-action);
  font: inherit;
  cursor: pointer;
  pointer-events: auto;
}

.dsq_toastAction:hover {
  text-decoration: underline;
}

@media (prefers-reduced-motion: reduce) {
  .dsq_toast {
    animation: none;
  }

  .dsq_toast::after {
    animation: none;
  }

  .dsq_toast[data-leaving='true'] {
    transform: translateX(-50%);
    clip-path: none;
    transition: none;
  }
}
`
