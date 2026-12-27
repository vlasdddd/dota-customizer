import type { CSSProperties, JSX } from 'react'

/** Пятилепестковый цветок сакуры для логотипа, акцентов и пустых состояний. */
export function SakuraBlossom({ className }: { className?: string }): JSX.Element {
  const petal = 'M0 -2 C-7 -9 -8 -19 0 -25 C8 -19 7 -9 0 -2Z'
  return (
    <svg viewBox="-30 -30 60 60" className={className} fill="none" aria-hidden="true">
      {[0, 72, 144, 216, 288].map((deg) => (
        <path
          key={deg}
          d={petal}
          transform={`rotate(${deg})`}
          fill="currentColor"
          fillOpacity="0.92"
          stroke="currentColor"
          strokeWidth="0.6"
        />
      ))}
      <circle r="3.4" fill="#ffe3a8" />
      <circle r="1.4" fill="#fff7e6" />
    </svg>
  )
}

const PETALS: Array<{ left: string; delay: string; duration: string; size: string; drift: string; opacity: number; hue: string }> = [
  { left: '4%', delay: '-2s', duration: '16s', size: '11px', drift: '14vw', opacity: 0.55, hue: '#ffb7d5' },
  { left: '12%', delay: '-11s', duration: '21s', size: '8px', drift: '-8vw', opacity: 0.42, hue: '#ffd3e4' },
  { left: '19%', delay: '-6s', duration: '18s', size: '13px', drift: '10vw', opacity: 0.5, hue: '#ff9fc5' },
  { left: '27%', delay: '-15s', duration: '24s', size: '7px', drift: '16vw', opacity: 0.36, hue: '#ffe0ec' },
  { left: '34%', delay: '-4s', duration: '19s', size: '10px', drift: '-12vw', opacity: 0.46, hue: '#ffafd0' },
  { left: '42%', delay: '-13s', duration: '22s', size: '12px', drift: '8vw', opacity: 0.4, hue: '#ffc4dc' },
  { left: '49%', delay: '-8s', duration: '17s', size: '8px', drift: '-14vw', opacity: 0.52, hue: '#ff9ec4' },
  { left: '56%', delay: '-18s', duration: '25s', size: '14px', drift: '12vw', opacity: 0.32, hue: '#ffd7e6' },
  { left: '63%', delay: '-1s', duration: '20s', size: '9px', drift: '10vw', opacity: 0.48, hue: '#ffb0d0' },
  { left: '70%', delay: '-9s', duration: '23s', size: '12px', drift: '-10vw', opacity: 0.38, hue: '#ffc8df' },
  { left: '77%', delay: '-14s', duration: '18s', size: '8px', drift: '13vw', opacity: 0.55, hue: '#ff9fc6' },
  { left: '84%', delay: '-5s', duration: '21s', size: '11px', drift: '-9vw', opacity: 0.45, hue: '#ffd2e3' },
  { left: '91%', delay: '-17s', duration: '26s', size: '9px', drift: '7vw', opacity: 0.34, hue: '#ffb8d5' },
  { left: '97%', delay: '-7s', duration: '19s', size: '12px', drift: '-15vw', opacity: 0.42, hue: '#ffc6dd' }
]

const SPARKLES = [
  { left: '8%', top: '18%', delay: '-1s', size: 3 },
  { left: '22%', top: '64%', delay: '-4.5s', size: 2 },
  { left: '37%', top: '12%', delay: '-2.5s', size: 2 },
  { left: '52%', top: '78%', delay: '-6s', size: 3 },
  { left: '66%', top: '22%', delay: '-3.5s', size: 2 },
  { left: '79%', top: '58%', delay: '-5.2s', size: 3 },
  { left: '92%', top: '34%', delay: '-2s', size: 2 }
]

/**
 * Фоновая «тёмная сакура»: глубокие сумерки, мягкие аврора-пятна, ветви сакуры по углам,
 * медленно опадающие лепестки и редкие искры. Слой декоративный и не перехватывает мышь.
 */
export function SakuraScene({ compact = false }: { compact?: boolean }): JSX.Element {
  return (
    <div aria-hidden="true" className={`sakura-scene pointer-events-none absolute inset-0 overflow-hidden ${compact ? 'sakura-scene-compact' : ''}`}>
      <div className="aurora-blob aurora-a" />
      <div className="aurora-blob aurora-b" />
      <div className="aurora-blob aurora-c" />
      <div className="sakura-moon">
        <span className="sakura-moon-glow" />
        <span className="sakura-moon-disc" />
      </div>

      <svg className="sakura-branch sakura-branch-tr" viewBox="0 0 560 430" fill="none">
        <defs>
          <linearGradient id="sakura-wood-tr" x1="560" y1="0" x2="80" y2="380" gradientUnits="userSpaceOnUse">
            <stop stopColor="#3a1f38" />
            <stop offset="0.55" stopColor="#29152b" />
            <stop offset="1" stopColor="#1a0d20" />
          </linearGradient>
          <radialGradient id="sakura-petal-tr" cx="0.35" cy="0.3" r="0.9">
            <stop stopColor="#ffe4ef" />
            <stop offset="0.55" stopColor="#ffa9cc" />
            <stop offset="1" stopColor="#e36aa0" />
          </radialGradient>
        </defs>
        <path d="M572 -6 C500 42 458 72 412 112 C370 148 340 190 292 222 C250 250 214 290 168 320" stroke="url(#sakura-wood-tr)" strokeWidth="15" strokeLinecap="round" opacity="0.72" />
        <path d="M432 98 C398 72 360 60 318 64 C290 67 262 60 236 44" stroke="url(#sakura-wood-tr)" strokeWidth="8" strokeLinecap="round" opacity="0.66" />
        <path d="M352 170 C332 140 300 124 268 116" stroke="url(#sakura-wood-tr)" strokeWidth="5.5" strokeLinecap="round" opacity="0.6" />
        <path d="M270 240 C296 264 314 294 320 326" stroke="url(#sakura-wood-tr)" strokeWidth="5" strokeLinecap="round" opacity="0.56" />
        <path d="M486 52 C470 28 452 16 430 6" stroke="url(#sakura-wood-tr)" strokeWidth="5" strokeLinecap="round" opacity="0.55" />

        {[
          [456, 72, 1.35, 18], [404, 104, 1.05, -28], [340, 66, 0.95, 12], [276, 56, 0.8, 42],
          [360, 132, 1.1, 8], [296, 118, 0.85, -20], [232, 204, 1.2, 24], [172, 286, 1.0, -12],
          [422, 36, 0.72, 34], [330, 286, 0.9, -36], [504, 24, 0.8, 15], [262, 152, 0.7, 20],
          [120, 342, 0.7, 5], [388, 158, 0.62, 48]
        ].map(([x, y, scale, rotate], i) => (
          <g key={i} transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`} opacity={0.84}>
            {[0, 72, 144, 216, 288].map((deg) => (
              <path
                key={deg}
                d="M0 -2 C-7 -9 -8 -19 0 -25 C8 -19 7 -9 0 -2Z"
                transform={`rotate(${deg})`}
                fill="url(#sakura-petal-tr)"
                stroke="#7d2f58"
                strokeOpacity="0.28"
                strokeWidth="0.7"
              />
            ))}
            <circle r="3.2" fill="#ffd58a" />
          </g>
        ))}
        <g fill="#ffc0d9" opacity="0.7">
          <ellipse cx="520" cy="76" rx="4.5" ry="2.2" transform="rotate(32 520 76)" />
          <ellipse cx="382" cy="196" rx="4" ry="2" transform="rotate(-18 382 196)" />
          <ellipse cx="206" cy="252" rx="5" ry="2.3" transform="rotate(46 206 252)" />
          <ellipse cx="146" cy="354" rx="4" ry="2" transform="rotate(-35 146 354)" />
        </g>
      </svg>

      <svg className="sakura-branch sakura-branch-bl" viewBox="0 0 470 390" fill="none">
        <defs>
          <linearGradient id="sakura-wood-bl" x1="0" y1="390" x2="430" y2="20" gradientUnits="userSpaceOnUse">
            <stop stopColor="#1a0d20" />
            <stop offset="0.5" stopColor="#2d1730" />
            <stop offset="1" stopColor="#40213b" />
          </linearGradient>
          <radialGradient id="sakura-petal-bl" cx="0.35" cy="0.3" r="0.9">
            <stop stopColor="#ffe7f0" />
            <stop offset="0.55" stopColor="#ffb2d0" />
            <stop offset="1" stopColor="#dd6a9d" />
          </radialGradient>
        </defs>
        <path d="M-12 398 C56 346 98 310 142 268 C190 222 224 184 278 152 C324 124 360 94 402 54" stroke="url(#sakura-wood-bl)" strokeWidth="13" strokeLinecap="round" opacity="0.6" />
        <path d="M150 260 C182 278 212 300 228 338" stroke="url(#sakura-wood-bl)" strokeWidth="6" strokeLinecap="round" opacity="0.55" />
        <path d="M290 144 C310 112 342 94 378 86" stroke="url(#sakura-wood-bl)" strokeWidth="5" strokeLinecap="round" opacity="0.5" />
        {[
          [60, 334, 1.15, -20], [124, 280, 0.95, 16], [176, 236, 0.85, -34], [226, 190, 1.1, 8],
          [282, 148, 0.8, 42], [352, 100, 0.72, -12], [212, 306, 0.85, 25], [368, 82, 0.62, 30],
          [20, 370, 0.7, 12], [250, 222, 0.6, -24]
        ].map(([x, y, scale, rotate], i) => (
          <g key={i} transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`} opacity={0.72}>
            {[0, 72, 144, 216, 288].map((deg) => (
              <path
                key={deg}
                d="M0 -2 C-7 -9 -8 -19 0 -25 C8 -19 7 -9 0 -2Z"
                transform={`rotate(${deg})`}
                fill="url(#sakura-petal-bl)"
                stroke="#7d2f58"
                strokeOpacity="0.25"
                strokeWidth="0.7"
              />
            ))}
            <circle r="3.1" fill="#ffd58a" />
          </g>
        ))}
      </svg>

      <div className="sakura-petals">
        {PETALS.map((p, i) => (
          <span
            key={i}
            className="sakura-petal"
            style={{
              left: p.left,
              width: p.size,
              height: `calc(${p.size} * 0.72)`,
              background: `linear-gradient(135deg, ${p.hue}, rgba(255,255,255,0.75))`,
              '--petal-opacity': p.opacity,
              animationDelay: p.delay,
              animationDuration: p.duration,
              '--petal-drift': p.drift
            } as CSSProperties}
          />
        ))}
      </div>

      <div className="sakura-sparkles">
        {SPARKLES.map((s, i) => (
          <span
            key={i}
            className="sakura-sparkle"
            style={{ left: s.left, top: s.top, width: s.size, height: s.size, animationDelay: s.delay } as CSSProperties}
          />
        ))}
      </div>
    </div>
  )
}

/** Маленькая декоративная ветка сакуры для карточек и шапок. */
export function SakuraSprig({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 120 120" className={className} fill="none" aria-hidden="true">
      <path d="M4 112 C30 92 48 76 66 52 C78 36 90 24 108 10" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" opacity="0.45" />
      <path d="M58 62 C44 50 34 38 26 22" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity="0.38" />
      <path d="M78 38 C88 38 98 42 108 50" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.35" />
      <g>
        {[{ x: 100, y: 16, s: 0.65, r: 15 }, { x: 68, y: 46, s: 0.55, r: -25 }, { x: 28, y: 24, s: 0.45, r: 30 }, { x: 90, y: 46, s: 0.35, r: -10 }].map((b, i) => (
          <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.r}) scale(${b.s})`}>
            {[0, 72, 144, 216, 288].map((deg) => (
              <path key={deg} d="M0 -2 C-7 -9 -8 -19 0 -25 C8 -19 7 -9 0 -2Z" transform={`rotate(${deg})`} fill="currentColor" fillOpacity="0.85" />
            ))}
            <circle r="3" fill="#ffe3a8" />
          </g>
        ))}
      </g>
    </svg>
  )
}
