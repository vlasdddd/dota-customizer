import type { DotaApi } from '../shared/types'

declare global {
  interface Window {
    dota: DotaApi
  }
}

export {}
