import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BOT_TEMPLATES, isRetiredBotTemplateId } from './bot-templates'
import { BOT_TEMPLATE_SKILL_LINES } from './bot-template-view'
import { RETIRED_BOT_TEMPLATE_TEXT } from './bot-template-catalog/retired'
import {
  botTemplateBotName,
  botTemplatePartWords,
  botTemplateText,
  botTemplateTextKeys
} from './bot-template-text'

// Why: en.json's value is what English renders, so a template edit must land in both catalogs too.
describe('template words in the English catalogs', () => {
  const expected = Object.fromEntries([
    ...BOT_TEMPLATES.flatMap(botTemplateTextKeys).map(([key, english]) => [
      `templates.${key}`,
      english
    ]),
    ...Object.entries(BOT_TEMPLATE_SKILL_LINES).map(([skill, english]) => [
      `templateSkills.lines.${skill}`,
      english
    ])
  ])

  const catalogWords = (catalog: string): Record<string, string> => {
    const bots = JSON.parse(readFileSync(join(process.cwd(), catalog), 'utf8')).bots
    const words: Record<string, string> = {}
    const walk = (node: unknown, path: string): void => {
      if (typeof node === 'string') {
        words[path] = node
      } else if (node && typeof node === 'object') {
        for (const [key, child] of Object.entries(node)) {
          walk(child, `${path}.${key}`)
        }
      }
    }
    // Retired templates keep their translations for historical records.
    for (const [id, node] of Object.entries(bots.templates ?? {})) {
      if (node && typeof node === 'object' && id !== 'category' && !isRetiredBotTemplateId(id)) {
        walk(node, `templates.${id}`)
      }
    }
    walk(bots.templateSkills?.lines, 'templateSkills.lines')
    return words
  }

  it.each(['src/renderer/src/i18n/locales/en.json', 'mobile/src/i18n/locales/en.json'])(
    '%s holds exactly the templates’ English',
    (catalog) => {
      expect(catalogWords(catalog)).toEqual(expected)
    }
  )
})

// A translator over the shipped zh catalog, as i18next resolves it: the catalog value, else the fallback.
const zh = JSON.parse(
  readFileSync(join(process.cwd(), 'src/renderer/src/i18n/locales/zh.json'), 'utf8')
)
const zhWords = new Map<string, string>()
const flatten = (node: unknown, path: string): void => {
  if (typeof node === 'string') {
    zhWords.set(path, node)
  } else if (node && typeof node === 'object') {
    for (const [key, child] of Object.entries(node)) {
      flatten(child, path ? `${path}.${key}` : key)
    }
  }
}
flatten(zh, '')
const tZh = (key: string, fallback: string, values: Record<string, unknown> = {}): string =>
  (zhWords.get(key) ?? fallback).replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match
  )
const docsUpkeep = BOT_TEMPLATES.find((template) => template.id === 'docs-upkeep')!

describe('a template in Chinese', () => {
  it('names the new bot in Chinese, free among the bots already there', () => {
    expect(botTemplateBotName(docsUpkeep, [], tZh)).toBe(zh.bots.templates['docs-upkeep'].name)
    expect(botTemplateBotName(docsUpkeep, [zh.bots.templates['docs-upkeep'].name], tZh)).toBe(
      `${zh.bots.templates['docs-upkeep'].name} 2`
    )
  })

  it('lists its skills, automations and schedules in Chinese', () => {
    const template = BOT_TEMPLATES.find((entry) => entry.id === 'pr-review')!
    const words = botTemplatePartWords(template, tZh)
    const own = zh.bots.templates['pr-review']
    expect(words.skills).toEqual([
      {
        skill: 'pr-review-checklist',
        name: `${zh.bots.templateSkills.prReviewChecklist}（pr-review-checklist）`,
        line: zh.bots.templateSkills.lines['pr-review-checklist']
      }
    ])
    expect(words.events).toEqual([
      {
        id: 'review-requested',
        trigger: own.events['review-requested'].trigger,
        action: own.events['review-requested'].action
      }
    ])
    expect(botTemplatePartWords(docsUpkeep, tZh).schedules).toEqual(
      docsUpkeep.schedules.map((schedule) => ({
        id: schedule.id,
        when: zh.bots.templates['docs-upkeep'].schedules[schedule.id].when,
        what: zh.bots.templates['docs-upkeep'].schedules[schedule.id].what
      }))
    )
  })
})

describe('words saved from a retired template', () => {
  const retired = Object.entries(RETIRED_BOT_TEMPLATE_TEXT)
  const en = JSON.parse(
    readFileSync(join(process.cwd(), 'src/renderer/src/i18n/locales/en.json'), 'utf8')
  )

  it.each(retired)('%s keeps only the words old records show', (id, text) => {
    expect(isRetiredBotTemplateId(id)).toBe(true)
    expect(BOT_TEMPLATES.some((template) => template.id === id)).toBe(false)
    expect(en.bots.templates[id]).toEqual(text)
  })

  it('covers every retired template left in the catalog', () => {
    expect(Object.keys(en.bots.templates).filter(isRetiredBotTemplateId).toSorted()).toEqual(
      retired.map(([id]) => id).toSorted()
    )
  })

  it.each(retired)('%s still reads in Chinese on old bots and cards', (id, text) => {
    expect(botTemplateText(text.line, tZh)).toBe(zh.bots.templates[id].line)
    for (const english of Object.values(text)) {
      expect(botTemplateText(english, tZh)).toMatch(/\p{Script=Han}/u)
    }
  })
})
