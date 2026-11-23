import type { DndApi } from './ipc'

declare global {
  interface Window {
    dnd: DndApi
  }
}

export {}
