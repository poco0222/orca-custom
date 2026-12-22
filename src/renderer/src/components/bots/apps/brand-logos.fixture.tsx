import { defineFixture } from '../../../component-fixtures/component-fixture'
import { BOT_MCP_APPS } from '../../../../../shared/bots/bot-mcp-apps'
import { BotAppBrandLogo } from './BotAppBrandLogo'
import { BotLogoBare } from './BotAppRow'

const BRAND_IDS = ['linear', 'github', ...BOT_MCP_APPS.map((app) => app.id), 'playwright']
const Cell = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div className="flex w-24 flex-col items-center gap-1 p-1">
    <div className="flex items-center gap-1.5">{children}</div>
    <span className="truncate text-2xs text-muted-foreground">{name}</span>
  </div>
)

// Every logo the shared resolver draws, at row and chip sizes, to audit tiles on both themes.
export const allLogos = defineFixture({
  width: 980,
  render: () => (
    <div className="flex flex-col gap-3 bg-background p-3">
      <h3 className="text-xs font-semibold">Bundled brands (BotAppBrandLogo)</h3>
      <div className="flex flex-wrap">
        {BRAND_IDS.map((id) => (
          <Cell key={id} name={id}>
            <BotAppBrandLogo app={{ id }} />
            <BotAppBrandLogo app={{ id }} size="sm" />
          </Cell>
        ))}
      </div>
    </div>
  )
})

// The same logos in a connector list's row: each one bare mark in one 20 px box.
export const bareLogos = defineFixture({
  width: 980,
  render: () => (
    <BotLogoBare.Provider value={true}>
      <div className="flex flex-col gap-3 bg-card p-3">
        <h3 className="text-xs font-semibold">Bundled brands, bare</h3>
        <div className="flex flex-wrap">
          {BRAND_IDS.map((id) => (
            <Cell key={id} name={id}>
              <BotAppBrandLogo app={{ id }} />
            </Cell>
          ))}
        </div>
      </div>
    </BotLogoBare.Provider>
  )
})
