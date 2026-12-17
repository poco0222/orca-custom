import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { TERMINAL_PANE_SPLIT_SOURCES } from '../../feature-education/feature-education-telemetry'

export const terminalPaneSplitSourceSchema = lazyZodSchema(() =>
  z.enum(TERMINAL_PANE_SPLIT_SOURCES)
)

export const terminalPaneSplitSchema = lazyZodSchema(() =>
  z
    .object({
      source: terminalPaneSplitSourceSchema,
      direction: z.enum(['vertical', 'horizontal'])
    })
    .strict()
)

// Why: measures the changed-on-disk conflict flow (issue #7265) per transport; deliberately path-free.
export const editorExternalChangeConflictShownSchema = lazyZodSchema(() =>
  z
    .object({
      surface: z.enum(['edit', 'unstaged-diff']),
      transport: z.enum(['local', 'ssh', 'runtime']),
      origin: z.enum(['live', 'restore'])
    })
    .strict()
)

export const editorExternalChangeConflictActionSchema = lazyZodSchema(() =>
  z
    .object({
      action: z.enum(['reload', 'keep', 'compare', 'undo_reload', 'save_overwrite']),
      surface: z.enum(['edit', 'unstaged-diff']),
      transport: z.enum(['local', 'ssh', 'runtime'])
    })
    .strict()
)

// Why: counts toast actions run above a modal (the escape hatch) so we know when that flow needs a redesign.
export const toastActionOverModalSchema = lazyZodSchema(() =>
  z
    .object({
      // Developer-chosen static toast ids only; dynamic or unnamed toasts report 'unnamed'.
      toast_id: z.string().regex(/^[a-z][a-z-]{0,63}$/),
      modal_kind: z.enum(['dialog', 'sheet']),
      raised_by: z.enum(['click', 'new_toast'])
    })
    .strict()
)
