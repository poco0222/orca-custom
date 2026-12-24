import type { ComponentProps } from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { MobileDriverOverlay } from './MobileDriverOverlay'

type OverlayProps = Pick<ComponentProps<typeof MobileDriverOverlay>, 'driver' | 'hasFitOverride'>

const overlayFixture = (props: OverlayProps, width = 640): ReturnType<typeof defineFixture> =>
  defineFixture({
    width,
    render: () => (
      <div className="relative h-56 overflow-hidden bg-background">
        <MobileDriverOverlay {...props} onAction={() => {}} onAllAction={() => {}} />
      </div>
    )
  })

const driving: OverlayProps = {
  driver: { kind: 'mobile', clientId: 'old-device' },
  hasFitOverride: false
}

export const controlledElsewhere = overlayFixture(driving)
export const narrow = overlayFixture(driving, 320)
export const sizeLeftBehind = overlayFixture({ driver: { kind: 'idle' }, hasFitOverride: true })
