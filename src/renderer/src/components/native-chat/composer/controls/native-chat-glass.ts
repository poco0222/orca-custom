import { CUSTOM_BUILD } from '../../../../../../shared/custom-build'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import './native-chat-glass.css'
export const glassComposer = () => CUSTOM_BUILD && !isWebClientLocation()
export const followCardLight = {
  'data-osp-card': '',
  onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const node = event.currentTarget
    const box = node.getBoundingClientRect()
    const x = `${Math.round(event.clientX - box.left)}px`
    node.style.setProperty('--osp-mx', x)
    // The reflection below the dock is painted by its wrapper, outside the card.
    if (node.hasAttribute('data-native-chat-dock-pinned')) {
      node.parentElement?.style.setProperty('--osp-reflection-x', x)
    }
    node.style.setProperty('--osp-my', `${Math.round(event.clientY - box.top)}px`)
  }
}
