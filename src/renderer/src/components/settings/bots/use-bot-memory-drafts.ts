import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { botErrorMessage } from '@/components/bots/bot-presentation'
import { useTranslate } from '@/i18n/use-translate'
import { type BotMemoryFact, findBotMemoryFact } from '../../../../../shared/bot-memory-lines'
import { botMemoryFactHasWords } from '../../../../../shared/bot-memory-quick-add'
import type { BotHomeFile } from './use-bot-home-file'
import { useSaveOnClose } from './use-save-on-close'

/** Changes to MEMORY.md, made on the bot's host so each is one history row and no turn end undoes
 *  it. `fact` names a fact by its words as the list shows them. */
export type BotMemoryEdits = {
  add: (text: string) => Promise<void>
  reword: (fact: string, text: string) => Promise<void>
  forget: (fact: string) => Promise<void>
}

type OpenDraft = {
  id: number
  /** Named by content: the bot may move or remove lines while the owner types. */
  fact: BotMemoryFact
  text: string
  /** From its submit until the list shows it; other drafts and closing go on meanwhile. */
  saving: boolean
}

export type BotMemoryDraft = OpenDraft & {
  setText: (text: string) => void
  save: () => void
  discard: () => void
}

/** The memory list's drafts, each with its own request: a save, its slow re-read or its failure
 *  touches only the draft it sent. Leaving a draft (another row, closing) saves it. */
export function useBotMemoryDrafts(
  file: Pick<BotHomeFile, 'refresh'> & { disk: string },
  edits: BotMemoryEdits
): {
  quickAdd: { text: string; saving: boolean; setText: (text: string) => void; save: () => void }
  drafts: BotMemoryDraft[]
  openEdit: (fact: BotMemoryFact) => void
  forget: (fact: BotMemoryFact) => void
} {
  const t = useTranslate()
  const [quickAdd, setQuickAdd] = useState({ text: '', saving: false })
  const [open, setOpen] = useState<readonly OpenDraft[]>([])
  const nextId = useRef(0)
  /** Facts being forgotten: neither forgotten twice nor opened to edit. */
  const forgetting = useRef(new Set<string>())
  const closed = useRef(false)
  useEffect(() => {
    closed.current = false
    return () => {
      closed.current = true
    }
  }, [])

  /** `text`: the draft being saved. Once the list closed nothing else holds it, so its failure does. */
  const send = async (change: () => Promise<void>, text?: string): Promise<boolean> => {
    try {
      await change()
      return true
    } catch (error) {
      const message = botErrorMessage(error)
      if (closed.current && text !== undefined) {
        toast.error(message, {
          description: text,
          duration: Infinity,
          action: {
            label: t('settings.bots.retry', 'Retry'),
            onClick: () => void send(change, text).then(file.refresh)
          }
        })
      } else {
        toast.error(message)
      }
      return false
    }
  }

  const patch = (id: number, change: Partial<OpenDraft>): void =>
    setOpen((current) =>
      current.map((draft) => (draft.id === id ? { ...draft, ...change } : draft))
    )
  const discard = (id: number): void =>
    setOpen((current) => current.filter((draft) => draft.id !== id))

  const saveDraft = async ({ id, fact, text, saving }: OpenDraft): Promise<void> => {
    if (saving || text.trim() === '') {
      return
    }
    patch(id, { saving: true })
    const at = findBotMemoryFact(file.disk, fact)
    const saved = await send(() => (at ? edits.reword(at.text, text) : edits.add(text)), text)
    if (!saved) {
      patch(id, { saving: false })
    }
    await file.refresh()
    if (saved) {
      discard(id)
    }
  }

  const saveQuickAdd = async (): Promise<void> => {
    const { text, saving } = quickAdd
    if (saving || !botMemoryFactHasWords(text)) {
      return
    }
    setQuickAdd({ text, saving: true })
    const saved = await send(() => edits.add(text.trim()), text.trim())
    setQuickAdd((current) => ({ text: saved ? '' : current.text, saving: false }))
    await file.refresh()
  }

  const forget = async (fact: BotMemoryFact): Promise<void> => {
    if (forgetting.current.has(fact.text)) {
      return
    }
    forgetting.current.add(fact.text)
    const forgot = await send(() => edits.forget(fact.text))
    if (!forgot) {
      forgetting.current.delete(fact.text)
    }
    await file.refresh()
    forgetting.current.delete(fact.text)
  }

  const isUnsaved = ({ fact, text, saving }: OpenDraft): boolean =>
    !saving && text.trim() !== '' && text !== fact.text

  const saveLeft = (): void => {
    for (const draft of open.filter(isUnsaved)) {
      void saveDraft(draft)
    }
  }

  const openEdit = (fact: BotMemoryFact): void => {
    if (forgetting.current.has(fact.text)) {
      return
    }
    saveLeft()
    const id = ++nextId.current
    // What was left stays only until its save lands, or fails and can be tried again.
    setOpen((current) => [
      ...current.filter((draft) => draft.saving || isUnsaved(draft)),
      { id, fact, text: fact.text, saving: false }
    ])
  }

  // Closing (Back, Escape, another bot) saves open drafts, as Soul's editor does.
  useSaveOnClose(() => {
    saveLeft()
    void saveQuickAdd()
  })

  return {
    quickAdd: {
      ...quickAdd,
      setText: (text) => setQuickAdd((current) => ({ ...current, text })),
      save: () => void saveQuickAdd()
    },
    drafts: open.map((draft) => ({
      ...draft,
      setText: (text) => patch(draft.id, { text }),
      save: () => void saveDraft(draft),
      discard: () => discard(draft.id)
    })),
    openEdit,
    forget: (fact) => void forget(fact)
  }
}
