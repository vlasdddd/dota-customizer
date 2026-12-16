import type { CategoryId, PackSelection, SupportLevel } from '@shared/types'

export interface ApplySummary {
  category: CategoryId
  targetId: string
  title: string
  subtitle: string
  imageUrl: string
  selections: PackSelection[]
  rows: Array<{ key: string; label?: string; name: string; imageUrl: string; support?: SupportLevel }>
  warnings: string[]
  supportLevel: SupportLevel
}

export interface ApplyDraftResult {
  summary: ApplySummary
  warnings: string[]
}
