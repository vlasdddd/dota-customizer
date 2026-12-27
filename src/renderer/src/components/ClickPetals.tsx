import { useEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import { PetalGlyph } from './Decor'

interface BurstPetal {
  id: number
  x: number
  y: number
  dx: number
  dy: number
  mx: number
  my: number
  rx: number
  r2: number
  ex: number
  ey: number
  er: number
  size: number
  duration: number
  delay: number
  tone: string
}

const CLICKABLE = [
  'button',
  '[role="button"]',
  'a[href]',
  '[role="tab"]',
  '[role="menuitem"]',
  'summary',
  'label',
  'select',
  'input',
  'textarea'
].join(', ')

/** Оттенки чёрного для лепестков, вылетающих при нажатии. */
const TONES = ['#070709', '#0d0d12', '#14141b', '#040405', '#101015']

let burstSeq = 0

function spawnBurst(clientX: number, clientY: number): BurstPetal[] {
  const count = 8
  const petals: BurstPetal[] = []
  for (let i = 0; i < count; i++) {
    const spread = (i - (count - 1) / 2) / ((count - 1) / 2) // от -1 до 1
    const angle = -Math.PI / 2 + spread * 1.08 + (Math.random() - 0.5) * 0.3
    const speed = 52 + Math.random() * 58
    const dx = Math.cos(angle) * speed * 1.2 + spread * 22
    const dy = Math.sin(angle) * speed
    const drift = (Math.random() - 0.5) * 46 + spread * 24
    const fall = 74 + Math.random() * 78
    const rot = spread * 140 + (Math.random() - 0.5) * 90
    petals.push({
      id: ++burstSeq,
      x: clientX + (Math.random() - 0.5) * 14,
      y: clientY + (Math.random() - 0.5) * 10,
      dx: Math.round(dx),
      dy: Math.round(dy),
      mx: Math.round(dx * 0.5),
      my: Math.round(dy * 0.72),
      rx: Math.round(rot * 0.45),
      r2: Math.round(rot * 0.8),
      ex: Math.round(dx + drift),
      ey: Math.round(dy + fall),
      er: Math.round(rot + 260 + (Math.random() - 0.5) * 60),
      size: 11 + Math.round(Math.random() * 9),
      duration: 720 + Math.round(Math.random() * 380),
      delay: Math.round(Math.random() * 55),
      tone: TONES[Math.floor(Math.random() * TONES.length)]
    })
  }
  return petals
}

/**
 * Чёрные лепестки, которые вылетают из точки клика по любой нажимаемой кнопке,
 * карточке, ссылке или переключателю. Слой не перехватывает мышь.
 */
export function ClickPetals(): JSX.Element {
  const [petals, setPetals] = useState<BurstPetal[]>([])
  const timers = useRef<number[]>([])

  useEffect(() => {
    const onPointerDown = (e: PointerEvent): void => {
      if (e.pointerType === 'mouse' && e.button !== 0) return
      const target = e.target instanceof Element ? e.target : null
      if (!target) return
      const trigger = target.closest(CLICKABLE)
      if (!trigger) return
      if ((trigger as HTMLButtonElement).disabled || trigger.getAttribute('aria-disabled') === 'true') return

      const created = spawnBurst(e.clientX, e.clientY)
      setPetals((prev) => [...prev.slice(-110), ...created])
      const ids = new Set(created.map((p) => p.id))
      const timer = window.setTimeout(() => {
        setPetals((prev) => prev.filter((p) => !ids.has(p.id)))
        timers.current = timers.current.filter((t) => t !== timer)
      }, 1300)
      timers.current.push(timer)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      timers.current.forEach((t) => window.clearTimeout(t))
      timers.current = []
    }
  }, [])

  return (
    <div aria-hidden="true" className="click-petals pointer-events-none fixed inset-0 z-[200] overflow-hidden">
      {petals.map((p) => (
        <span
          key={p.id}
          className="click-petal"
          style={
            {
              left: p.x,
              top: p.y,
              width: p.size,
              height: Math.round(p.size * 1.25),
              color: p.tone,
              '--dx': `${p.dx}px`,
              '--dy': `${p.dy}px`,
              '--mx': `${p.mx}px`,
              '--my': `${p.my}px`,
              '--rx': `${p.rx}deg`,
              '--r2': `${p.r2}deg`,
              '--ex': `${p.ex}px`,
              '--ey': `${p.ey}px`,
              '--er': `${p.er}deg`,
              animationDuration: `${p.duration}ms`,
              animationDelay: `${p.delay}ms`
            } as CSSProperties
          }
        >
          <PetalGlyph outlined className="h-full w-full" />
        </span>
      ))}
    </div>
  )
}
