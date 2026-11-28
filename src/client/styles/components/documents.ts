export const DOCUMENTS_CSS = `
.dsq_fileAnchor {
  position: relative;
}

.dsq_fileOverlay {
  position: absolute;
  inset: 0;
  z-index: 6;
  display: block;
  overflow: visible;
  font-family: var(--dsq-font);
  line-height: normal;
  white-space: normal;
  pointer-events: none;
}

.dsq_fileHighlight {
  position: absolute;
  border-radius: 2px;
  background: color-mix(in srgb, var(--dsq-accent) 24%, transparent);
  border-bottom: 1px solid color-mix(in srgb, var(--dsq-accent) 58%, transparent);
  pointer-events: none;
  user-select: none;
}

.dsq_fileBadge {
  position: absolute;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  block-size: 16px;
  padding: 0 4px;
  border: 0;
  border-radius: 999px;
  background: var(--dsq-accent);
  color: var(--dsq-label-inverted);
  font: 600 10px/1 var(--dsq-font);
  font-variant-numeric: tabular-nums;
  box-shadow: 0 1px 4px color-mix(in srgb, var(--dsq-accent) 35%, transparent);
  cursor: pointer;
  pointer-events: auto;
  user-select: none;
}

.dsq_fileBadge:focus-visible {
  outline: 2px solid var(--dsq-focus-ring);
  outline-offset: 2px;
}

.dsq_fileBadgeFlash {
  animation: dsq-file-badge-flash 1.4s cubic-bezier(0.2, 0.8, 0.2, 1);
}

@keyframes dsq-file-badge-flash {
  0%,
  100% {
    transform: scale(1);
  }
  18% {
    transform: scale(1.35);
    box-shadow: 0 0 0 5px color-mix(in srgb, var(--dsq-accent) 22%, transparent);
  }
  42% {
    transform: scale(1);
  }
  62% {
    transform: scale(1.18);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dsq_fileBadgeFlash {
    animation: none;
    outline: 2px solid var(--dsq-focus-ring);
    outline-offset: 2px;
  }
}
`
