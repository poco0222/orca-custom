import { Editor, type AnyExtension } from '@tiptap/core'
import { encodeRawMarkdownHtmlForRichEditor } from '../raw-source/raw-markdown-html'
import { createRichMarkdownExtensions } from '../schema/rich-markdown-extensions'
import {
  createRichMarkdownEditorCodec,
  type RichMarkdownEditorCodec
} from './rich-markdown-source-transport'
import {
  createRichMarkdownHtmlSuperscriptLinkContext,
  type RichMarkdownHtmlSuperscriptLinkContext
} from '../citations/rich-markdown-html-superscript-link-context'
import {
  setRichMarkdownImageResolverContext,
  type RichMarkdownImageResolverContext
} from '../images/rich-markdown-image-context'
import { normalizeEmptyListItems } from '../schema/rich-markdown-normalize'

export type RichMarkdownReconcileSerializerContext = {
  htmlSuperscriptLinkContext: RichMarkdownHtmlSuperscriptLinkContext
  imageResolverContext: RichMarkdownImageResolverContext
}

type RichMarkdownReserializeConfig = {
  createExtensions: (codec: RichMarkdownEditorCodec) => AnyExtension[]
  /** Whatever the live editor applies after loading Markdown. */
  normalize?: (editor: Editor) => void
  htmlSuperscriptLinks?: boolean
  imageResolverContext?: RichMarkdownImageResolverContext
}

/** Load and serialize `content` in a throwaway editor configured like the live one; a mismatch would needlessly canonicalize source. Return null on failure. */
export function reserializeRichMarkdown(
  content: string,
  {
    createExtensions,
    normalize,
    htmlSuperscriptLinks = false,
    imageResolverContext
  }: RichMarkdownReserializeConfig
): string | null {
  try {
    const codec = createRichMarkdownEditorCodec()
    const editor = new Editor({
      element: null,
      extensions: createExtensions(codec),
      content: encodeRawMarkdownHtmlForRichEditor(content, codec, { htmlSuperscriptLinks }),
      contentType: 'markdown',
      onBeforeCreate: ({ editor: nextEditor }) => {
        if (imageResolverContext) {
          setRichMarkdownImageResolverContext(nextEditor, imageResolverContext)
        }
      }
    })
    try {
      normalize?.(editor)
      return editor.getMarkdown()
    } finally {
      editor.destroy()
    }
  } catch {
    return null
  }
}

/** `reserializeRichMarkdown` configured like the file editor. */
export function serializeRichMarkdownForReconcile(
  content: string,
  { htmlSuperscriptLinkContext, imageResolverContext }: RichMarkdownReconcileSerializerContext
): string | null {
  return reserializeRichMarkdown(content, {
    createExtensions: (codec) => {
      // Snapshot live link-classification context without subscribing the throwaway editor to it.
      const { version: _version, ...snapshot } = htmlSuperscriptLinkContext.getSnapshot()
      return createRichMarkdownExtensions({
        codec,
        htmlSuperscriptLinks: true,
        htmlSuperscriptLinkContext: createRichMarkdownHtmlSuperscriptLinkContext(snapshot)
      })
    },
    normalize: normalizeEmptyListItems,
    htmlSuperscriptLinks: true,
    imageResolverContext
  })
}
