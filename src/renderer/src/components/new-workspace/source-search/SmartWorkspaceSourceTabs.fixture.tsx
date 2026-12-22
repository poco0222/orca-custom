import { useState } from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { getSmartWorkspaceNameModes } from './smart-workspace-localized-options'
import { SmartWorkspaceSourceTabs } from './SmartWorkspaceSourceTabs'
import type { WorkItemSourceMode } from '../name-field/smart-workspace-name-field-model'

function Preview() {
  const [mode, setMode] = useState<WorkItemSourceMode>('smart')
  return (
    <SmartWorkspaceSourceTabs
      model={{ mode, availableModes: getSmartWorkspaceNameModes() }}
      onModeChange={setMode}
    />
  )
}

export const iconOnly = defineFixture({
  width: 480,
  render: () => (
    <div className="rounded-xl border border-border bg-background p-5">
      <Preview />
    </div>
  )
})

export const tooltip = defineFixture({
  width: 560,
  render: () => (
    <div className="rounded-xl border border-border bg-background p-5 pt-12">
      <Preview />
    </div>
  ),
  interact: async (frame) => {
    const trigger = frame.querySelector('[data-smart-name-mode="github"]')
    trigger?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
    trigger?.dispatchEvent(new FocusEvent('focus'))
    await new Promise((resolve) => setTimeout(resolve, 800))
  }
})
