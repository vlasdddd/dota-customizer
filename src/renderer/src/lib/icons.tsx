import type { JSX } from 'react'
import {
  Shield, Zap, Sparkles, Package, Eye, Mountain, Image, Music, LayoutGrid, Layers, UserRound, CloudRain,
  CircleUserRound, Crown, Shirt, Hand, Swords, Wind, Footprints, Feather, Gem, Flame, Box,
  CircleDot, Castle, type LucideIcon
} from 'lucide-react'

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  shield: Shield,
  zap: Zap,
  sparkles: Sparkles,
  'cloud-rain': CloudRain,
  package: Package,
  castle: Castle,
  eye: Eye,
  mountain: Mountain,
  image: Image,
  music: Music,
  layout: LayoutGrid,
  layers: Layers
}

const SLOT_ICONS: Record<string, LucideIcon> = {
  persona_selector: UserRound,
  hero_base: Crown,
  head: UserRound,
  body_head: CircleUserRound,
  hair: Crown,
  shoulder: Shirt,
  neck: Gem,
  arms: Hand,
  gloves: Hand,
  weapon: Swords,
  weapon2: Swords,
  offhand_weapon: Shield,
  offhand_weapon2: Shield,
  offhand: Shield,
  back: Wind,
  belt: CircleDot,
  armor: Shield,
  legs: Footprints,
  mount: Box,
  tail: Feather,
  wings: Feather,
  summon: Sparkles,
  ambient_effects: Zap,
  ability_ultimate: Flame,
  voice: Music,
  costume: Shirt,
  misc: Box,
  shapeshift: Sparkles,
  hero_effigy: Crown,
  taunt: Sparkles
}

export function CategoryIcon({ name, className }: { name: string; className?: string }): JSX.Element {
  const Icon = CATEGORY_ICONS[name] || Layers
  return <Icon className={className} strokeWidth={1.8} />
}

export function SlotIcon({ name, className }: { name: string; className?: string }): JSX.Element {
  const Icon = SLOT_ICONS[name] || Box
  return <Icon className={className} strokeWidth={1.8} />
}
