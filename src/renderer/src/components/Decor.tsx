import type { CSSProperties, JSX } from 'react'

/** Четырёхлучевая звезда в минималистичном монохромном стиле. */
export function StarBurst({ className, style }: { className?: string; style?: CSSProperties }): JSX.Element {
  return (
    <svg viewBox="-30 -30 60 60" className={className} style={style} fill="none" aria-hidden="true">
      <path d="M0 -27 C2 -9 9 -2 27 0 C9 2 2 9 0 27 C-2 9 -9 2 -27 0 C-9 -2 -2 -9 0 -27Z" fill="currentColor" />
      <circle r="2.4" fill="#050506" fillOpacity="0.25" />
    </svg>
  )
}

/** Угловатый знак бренда: стремительная «A»-вершина со звездой. */
export function BrandGlyph({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
      <path d="M14.6 4 25 27.5h-5.2L14.6 15.4 9.4 27.5H4.2L14.6 4Z" fill="currentColor" />
      <path d="M14.6 19.8 17.3 25.6 14.6 29.8 11.9 25.6 14.6 19.8Z" fill="currentColor" fillOpacity="0.72" />
      <path d="M25.2 3.2 26.2 7.2 30.2 8.2 26.2 9.2 25.2 13.2 24.2 9.2 20.2 8.2 24.2 7.2 25.2 3.2Z" fill="currentColor" />
    </svg>
  )
}

const STARS: Array<{ left: string; top: string; size: string; delay: string; duration: string; opacity: number }> = [
  { left: '3%', top: '12%', size: '2px', delay: '-0.4s', duration: '4.2s', opacity: 0.7 },
  { left: '7%', top: '34%', size: '1.5px', delay: '-2.2s', duration: '3.6s', opacity: 0.45 },
  { left: '11%', top: '58%', size: '2px', delay: '-1.3s', duration: '5.1s', opacity: 0.6 },
  { left: '15%', top: '22%', size: '1px', delay: '-3.1s', duration: '4.8s', opacity: 0.5 },
  { left: '18%', top: '81%', size: '2px', delay: '-2.7s', duration: '4.4s', opacity: 0.55 },
  { left: '22%', top: '47%', size: '1.5px', delay: '-0.9s', duration: '5.4s', opacity: 0.38 },
  { left: '26%', top: '9%', size: '1px', delay: '-1.8s', duration: '3.9s', opacity: 0.6 },
  { left: '31%', top: '67%', size: '2px', delay: '-3.8s', duration: '6.1s', opacity: 0.5 },
  { left: '36%', top: '27%', size: '1.5px', delay: '-2.5s', duration: '4.7s', opacity: 0.42 },
  { left: '41%', top: '86%', size: '1px', delay: '-1.1s', duration: '5.8s', opacity: 0.55 },
  { left: '45%', top: '15%', size: '2px', delay: '-3.4s', duration: '5.2s', opacity: 0.5 },
  { left: '49%', top: '53%', size: '1px', delay: '-0.2s', duration: '3.8s', opacity: 0.4 },
  { left: '54%', top: '32%', size: '2px', delay: '-2.9s', duration: '5.7s', opacity: 0.42 },
  { left: '58%', top: '76%', size: '1.5px', delay: '-4.1s', duration: '6.3s', opacity: 0.5 },
  { left: '63%', top: '11%', size: '1px', delay: '-1.6s', duration: '4.5s', opacity: 0.65 },
  { left: '67%', top: '44%', size: '2px', delay: '-2.1s', duration: '5.5s', opacity: 0.44 },
  { left: '71%', top: '69%', size: '1px', delay: '-3.6s', duration: '4.9s', opacity: 0.55 },
  { left: '76%', top: '23%', size: '2px', delay: '-0.7s', duration: '5.3s', opacity: 0.6 },
  { left: '80%', top: '88%', size: '1.5px', delay: '-2.4s', duration: '4.6s', opacity: 0.45 },
  { left: '84%', top: '38%', size: '1px', delay: '-4.3s', duration: '6.6s', opacity: 0.5 },
  { left: '88%', top: '14%', size: '2px', delay: '-1.9s', duration: '5.9s', opacity: 0.55 },
  { left: '92%', top: '63%', size: '1.5px', delay: '-3.2s', duration: '4.3s', opacity: 0.4 },
  { left: '96%', top: '29%', size: '1px', delay: '-0.5s', duration: '5.6s', opacity: 0.62 },
  { left: '34%', top: '40%', size: '1px', delay: '-2.8s', duration: '6.4s', opacity: 0.35 },
  { left: '6%', top: '92%', size: '1.5px', delay: '-1.4s', duration: '5.0s', opacity: 0.45 },
  { left: '60%', top: '6%', size: '2px', delay: '-4.6s', duration: '6.8s', opacity: 0.4 }
]

const SPARKLES: Array<{ left: string; top: string; size: number; delay: string; duration: string; opacity: number }> = [
  { left: '5%', top: '19%', size: 9, delay: '-1.2s', duration: '4.8s', opacity: 0.65 },
  { left: '13%', top: '74%', size: 7, delay: '-3.4s', duration: '5.6s', opacity: 0.5 },
  { left: '24%', top: '29%', size: 6, delay: '-0.6s', duration: '4.2s', opacity: 0.45 },
  { left: '38%', top: '10%', size: 8, delay: '-2.8s', duration: '6.1s', opacity: 0.55 },
  { left: '52%', top: '21%', size: 7, delay: '-4.2s', duration: '5.3s', opacity: 0.5 },
  { left: '66%', top: '8%', size: 9, delay: '-1.9s', duration: '6.6s', opacity: 0.6 },
  { left: '79%', top: '52%', size: 6, delay: '-3.1s', duration: '4.9s', opacity: 0.4 },
  { left: '91%', top: '77%', size: 8, delay: '-2.3s', duration: '5.8s', opacity: 0.5 },
  { left: '44%', top: '63%', size: 5, delay: '-4.9s', duration: '7.2s', opacity: 0.35 }
]

const SHOOTING_STARS: Array<{ left: string; top: string; delay: string; duration: string; scale: number }> = [
  { left: '66%', top: '8%', delay: '-1s', duration: '8.5s', scale: 1 },
  { left: '90%', top: '22%', delay: '-5.5s', duration: '11.5s', scale: 0.75 },
  { left: '42%', top: '14%', delay: '-8.2s', duration: '13.5s', scale: 0.6 },
  { left: '74%', top: '34%', delay: '-10.6s', duration: '15.5s', scale: 0.5 }
]

/**
 * Монохромное звёздное небо: глубокий чёрный фон, мерцающие звёзды,
 * четырёхлучевые искры и падающие звёзды. Слой декоративный и не ловит мышь.
 */
export function StarfieldScene({ compact = false }: { compact?: boolean }): JSX.Element {
  return (
    <div aria-hidden="true" className={`starfield-scene pointer-events-none absolute inset-0 overflow-hidden ${compact ? 'starfield-compact' : ''}`}>
      <div className="starfield-nebula starfield-nebula-a" />
      <div className="starfield-nebula starfield-nebula-b" />
      <div className="starfield-orb" />
      <div className="starfield-stars">
        {STARS.map((s, i) => (
          <span
            key={i}
            className="starfield-star"
            style={{
              left: s.left,
              top: s.top,
              width: s.size,
              height: s.size,
              opacity: s.opacity,
              animationDelay: s.delay,
              animationDuration: s.duration
            }}
          />
        ))}
        {SPARKLES.map((s, i) => (
          <StarBurst
            key={`sp-${i}`}
            className="starfield-star"
            // Размер и позиция искры; анимация та же, что у звёзд.
            style={{
              left: s.left,
              top: s.top,
              width: s.size,
              height: s.size,
              color: '#ffffff',
              background: 'transparent',
              boxShadow: 'none',
              opacity: s.opacity,
              animationDelay: s.delay,
              animationDuration: s.duration
            }}
          />
        ))}
      </div>
      <div className="starfield-shooting">
        {SHOOTING_STARS.map((s, i) => (
          <span
            key={i}
            className="shooting-star"
            style={{
              left: s.left,
              top: s.top,
              animationDelay: s.delay,
              animationDuration: s.duration,
              scale: String(s.scale)
            } as CSSProperties}
          />
        ))}
      </div>
      <div className="starfield-vignette" />
    </div>
  )
}

/** Небольшая группа звёзд для акцентов в интерфейсе. */
export function StarCluster({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 120 80" className={className} fill="none" aria-hidden="true">
      <path d="M20 58 C34 46 44 38 56 28" stroke="currentColor" strokeWidth="1" strokeDasharray="2 4" opacity="0.28" />
      {[
        [12, 66, 0.42, 0.45],
        [34, 44, 0.6, 0.8],
        [55, 26, 0.75, 0.9],
        [72, 48, 0.36, 0.55],
        [92, 20, 0.5, 0.7],
        [104, 58, 0.3, 0.4],
        [62, 64, 0.26, 0.35],
        [82, 38, 0.32, 0.5]
      ].map(([x, y, s, o], i) => (
        <g key={i} transform={`translate(${x} ${y}) scale(${s})`} opacity={o}>
          <path d="M0 -24 C2 -8 8 -2 24 0 C8 2 2 8 0 24 C-2 8 -8 2 -24 0 C-8 -2 -2 -8 0 -24Z" fill="currentColor" />
        </g>
      ))}
    </svg>
  )
}
