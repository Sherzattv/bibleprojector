/** Полный экран для /tv/ — тот же DisplayView, что у проектора, со своим каналом */
import { mount, unmount } from 'svelte'
import '../app.css'
import DisplayView from '../lib/components/display/DisplayView.svelte'
import type { Channel } from '../lib/projector/link.svelte'

;(window as unknown as { bpFullScreen: unknown }).bpFullScreen = {
  mount(target: HTMLElement, channel: Channel) {
    const app = mount(DisplayView, { target, props: { channel } })
    return () => void unmount(app)
  },
}
