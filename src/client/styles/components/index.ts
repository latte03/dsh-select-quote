/**
 * Layer 3 composition. Module order is cascade order: do not reorder.
 */
import { SELECTION_CSS } from './selection.ts'
import { MODEL_CSS } from './model.ts'
import { ANNOTATIONS_CSS } from './annotations.ts'
import { DOCUMENTS_CSS } from './documents.ts'
import { COMPOSER_CSS } from './composer.ts'
import { PREVIEW_CSS } from './preview.ts'
import { HANDOFF_CSS } from './handoff.ts'
import { TOAST_CSS } from './toast.ts'
import { A11Y_CSS } from './a11y.ts'
import { SETTINGS_CSS } from './settings.ts'
import { SIDE_CSS } from './side.ts'

export const COMPONENTS_CSS = [SELECTION_CSS, MODEL_CSS, ANNOTATIONS_CSS, DOCUMENTS_CSS, COMPOSER_CSS, PREVIEW_CSS, HANDOFF_CSS, TOAST_CSS, A11Y_CSS, SETTINGS_CSS, SIDE_CSS].join('\n\n')
