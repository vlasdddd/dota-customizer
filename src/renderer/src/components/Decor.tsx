import type { CSSProperties, JSX } from 'react'

/** Контур лепестка сакуры: основание в (0, 0), выемка наверху. */
const PETAL_D = 'M0 0 C-8 -5 -12 -14 -9 -21 C-6 -26 -1.5 -24 0 -19 C1.5 -24 6 -26 9 -21 C12 -14 8 -5 0 0 Z'
const PETAL_ANGLES = [0, 72, 144, 216, 288]

/** Четырёхлучевая звезда в минималистичном монохромном стиле. */
export function StarBurst({ className, style }: { className?: string; style?: CSSProperties }): JSX.Element {
  return (
    <svg viewBox="-30 -30 60 60" className={className} style={style} fill="none" aria-hidden="true">
      <path d="M0 -27 C2 -9 9 -2 27 0 C9 2 2 9 0 27 C-2 9 -9 2 -27 0 C-9 -2 -2 -9 0 -27Z" fill="currentColor" />
      <circle r="2.4" fill="#050506" fillOpacity="0.25" />
    </svg>
  )
}

/** Отдельный лепесток сакуры. */
export function PetalGlyph({ className, style }: { className?: string; style?: CSSProperties }): JSX.Element {
  return (
    <svg viewBox="0 0 24 30" className={className} style={style} fill="none" aria-hidden="true">
      <path d="M12 28.5 C4.5 23.5 1.5 15 4 7.5 C6 2.5 9.8 2 12 6.2 C14.2 2 18 2.5 20 7.5 C22.5 15 19.5 23.5 12 28.5Z" fill="currentColor" />
      <path d="M12 24.5 C12.3 19 12.3 14 12 9.5" stroke="#0a0a0c" strokeOpacity="0.24" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  )
}

function blossomDots(fill: string): JSX.Element[] {
  return PETAL_ANGLES.map((deg) => {
    const a = ((deg + 36) * Math.PI) / 180
    return <circle key={`st-${deg}`} cx={Math.cos(a) * 3.1} cy={Math.sin(a) * 3.1} r="0.95" fill={fill} />
  })
}

/** Знак бренда: геометричный пятилепестковый цветок сакуры. */
export function SakuraMark({ className, style }: { className?: string; style?: CSSProperties }): JSX.Element {
  return (
    <svg viewBox="-34 -34 68 68" className={className} style={style} fill="none" aria-hidden="true">
      {PETAL_ANGLES.map((deg) => (
        <path
          key={deg}
          d={PETAL_D}
          transform={`rotate(${deg}) scale(1.08)`}
          fill="currentColor"
          stroke="#070709"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
      ))}
      <circle r="6.4" fill="#070709" />
      {blossomDots('currentColor')}
      <circle r="1.4" fill="currentColor" />
    </svg>
  )
}

/** Декоративный цветок сакуры для иконок и акцентов. */
export function SakuraBlossom({ className, style }: { className?: string; style?: CSSProperties }): JSX.Element {
  return (
    <svg viewBox="-34 -34 68 68" className={className} style={style} fill="none" aria-hidden="true">
      {PETAL_ANGLES.map((deg) => (
        <path key={deg} d={PETAL_D} transform={`rotate(${deg}) scale(1.06)`} fill="currentColor" stroke="#08080a" strokeOpacity="0.35" strokeWidth="1.4" strokeLinejoin="round" />
      ))}
      {PETAL_ANGLES.map((deg) => (
        <path key={`v-${deg}`} d="M0 -5 L0 -14" transform={`rotate(${deg})`} stroke="#08080a" strokeOpacity="0.24" strokeWidth="1" strokeLinecap="round" />
      ))}
      <circle r="5.6" fill="#08080a" />
      {blossomDots('currentColor')}
      <circle r="1.3" fill="currentColor" />
    </svg>
  )
}

/** Небольшая веточка сакуры для карточек и подписей. */
export function SakuraSprig({ className, style }: { className?: string; style?: CSSProperties }): JSX.Element {
  return (
    <svg viewBox="0 0 130 88" className={className} style={style} fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeLinecap="round" fill="none">
        <path d="M4 84 C 28 68 44 52 64 38 C 82 26 100 16 126 8" strokeWidth="2.4" opacity="0.75" />
        <path d="M64 38 C 66 28 66 18 62 6" strokeWidth="1.4" opacity="0.55" />
        <path d="M44 52 C 34 42 28 32 26 18" strokeWidth="1.4" opacity="0.55" />
        <path d="M92 24 C 102 28 110 34 116 42" strokeWidth="1.2" opacity="0.45" />
      </g>
      <Flower x={64} y={36} size={23} rotate={6} opacity={0.95} />
      <Flower x={27} y={18} size={16} rotate={-18} opacity={0.8} fill="#d7d7e0" />
      <Flower x={62} y={6} size={14} rotate={28} opacity={0.78} fill="#e6e6ee" />
      <Flower x={106} y={18} size={17} rotate={-8} opacity={0.85} />
      <Flower x={116} y={42} size={11} rotate={32} opacity={0.65} fill="#d7d7e0" />
      <Bud x={40} y={62} size={4.2} rotate={-34} />
      <Bud x={88} y={30} size={3.6} rotate={36} />
    </svg>
  )
}

function Flower({
  x,
  y,
  size,
  rotate = 0,
  opacity = 1,
  fill = '#f4f4f7',
  ink = '#0a0a0c'
}: {
  x: number
  y: number
  size: number
  rotate?: number
  opacity?: number
  fill?: string
  ink?: string
}): JSX.Element {
  const s = size / 26
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${s})`} opacity={opacity}>
      {PETAL_ANGLES.map((deg) => (
        <path key={deg} d={PETAL_D} transform={`rotate(${deg})`} fill={fill} stroke={ink} strokeWidth="1.15" strokeLinejoin="round" />
      ))}
      {PETAL_ANGLES.map((deg) => (
        <path key={`vein-${deg}`} d="M0 -5 L0 -13" transform={`rotate(${deg})`} stroke={ink} strokeOpacity="0.28" strokeWidth="0.9" strokeLinecap="round" />
      ))}
      <circle r="5.2" fill={ink} />
      {blossomDots(fill)}
      <circle r="1.3" fill={fill} />
    </g>
  )
}

function Bud({ x, y, size = 5, rotate = 0, opacity = 0.9 }: { x: number; y: number; size?: number; rotate?: number; opacity?: number }): JSX.Element {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate})`} opacity={opacity}>
      <path
        d={`M0 0 C-${size} -${size * 0.55} -${size * 0.55} -${size * 1.5} 0 -${size * 2} C${size * 0.55} -${size * 1.5} ${size} -${size * 0.55} 0 0 Z`}
        fill="#f4f4f7"
        stroke="#0a0a0c"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </g>
  )
}

function DriftingPetal({ x, y, size, rotate = 0, opacity = 0.7, fill = '#f1f1f5' }: { x: number; y: number; size: number; rotate?: number; opacity?: number; fill?: string }): JSX.Element {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${size / 26}) translate(0 12)`} opacity={opacity}>
      <path d={PETAL_D} fill={fill} stroke="#0a0a0c" strokeOpacity="0.4" strokeWidth="0.9" />
    </g>
  )
}

/** Крупная композиция «луна и ветви сакуры» для hero-баннера. */
export function SakuraHeroArt({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 360 300" className={className} fill="none" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="sh-moon" cx="38%" cy="34%" r="78%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="52%" stopColor="#e9e9f0" />
          <stop offset="100%" stopColor="#b6b6c6" />
        </radialGradient>
        <radialGradient id="sh-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.32" />
          <stop offset="52%" stopColor="#ffffff" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="sh-branch" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#5f5f6d" />
          <stop offset="50%" stopColor="#aeaeBD" />
          <stop offset="100%" stopColor="#e9e9f1" />
        </linearGradient>
      </defs>

      {/* Луна */}
      <circle cx="256" cy="94" r="132" fill="url(#sh-halo)" />
      <circle cx="256" cy="94" r="68" fill="url(#sh-moon)" opacity="0.95" />
      <circle cx="256" cy="94" r="77" stroke="#ffffff" strokeOpacity="0.22" strokeDasharray="2 7" />
      <g fill="#8f8fa2" opacity="0.22">
        <circle cx="231" cy="70" r="10" />
        <circle cx="276" cy="112" r="14" />
        <circle cx="245" cy="123" r="6" />
        <circle cx="284" cy="73" r="5" />
      </g>

      {/* Ветви */}
      <g stroke="url(#sh-branch)" strokeLinecap="round" fill="none">
        <path d="M-14 306 C 24 262 62 240 104 216 C 150 190 186 172 226 150 C 268 128 306 112 366 92" strokeWidth="9" />
        <path d="M-10 296 C 30 250 62 232 98 209" strokeWidth="2.4" stroke="#ffffff" strokeOpacity="0.35" />
        <path d="M104 216 C 116 184 128 152 124 112 C 122 92 112 76 96 60" strokeWidth="5" />
        <path d="M124 112 C 140 94 162 82 188 76" strokeWidth="3" />
        <path d="M226 150 C 244 168 268 180 294 184" strokeWidth="3.2" />
        <path d="M300 116 C 318 104 334 94 352 78" strokeWidth="2.4" />
      </g>
      <g stroke="#a7a7b6" strokeLinecap="round" fill="none" opacity="0.9">
        <path d="M62 238 C 78 218 88 200 92 178" strokeWidth="2" />
        <path d="M188 76 C 198 62 206 50 214 36" strokeWidth="2" />
        <path d="M268 178 C 276 194 286 204 296 214" strokeWidth="1.8" />
        <path d="M320 124 C 330 132 338 142 344 156" strokeWidth="1.6" />
      </g>

      {/* Цветы */}
      <Flower x={60} y={236} size={27} rotate={12} />
      <Flower x={92} y={178} size={18} rotate={-24} opacity={0.92} />
      <Flower x={126} y={74} size={31} rotate={8} />
      <Flower x={96} y={62} size={17} rotate={44} opacity={0.88} fill="#dcdce6" />
      <Flower x={160} y={82} size={21} rotate={-16} />
      <Flower x={188} y={76} size={14} rotate={28} opacity={0.85} fill="#e4e4ec" />
      <Flower x={124} y={150} size={22} rotate={-8} />
      <Flower x={178} y={186} size={19} rotate={22} opacity={0.92} />
      <Flower x={232} y={142} size={29} rotate={-10} />
      <Flower x={284} y={132} size={20} rotate={30} opacity={0.92} />
      <Flower x={330} y={98} size={25} rotate={-18} />
      <Flower x={294} y={186} size={15} rotate={10} opacity={0.88} />
      <Flower x={342} y={152} size={13} rotate={40} opacity={0.8} fill="#dcdce6" />

      <Bud x={44} y={252} size={6} rotate={-30} />
      <Bud x={142} y={120} size={5} rotate={40} />
      <Bud x={212} y={40} size={5} rotate={10} />
      <Bud x={306} y={206} size={5} rotate={150} />
      <Bud x={352} y={76} size={4.5} rotate={30} />

      {/* Опавшие лепестки */}
      <DriftingPetal x={216} y={222} size={15} rotate={38} opacity={0.72} />
      <DriftingPetal x={72} y={112} size={12} rotate={-30} opacity={0.56} />
      <DriftingPetal x={312} y={46} size={11} rotate={64} opacity={0.6} />
      <DriftingPetal x={152} y={258} size={10} rotate={-12} opacity={0.5} />
      <DriftingPetal x={272} y={246} size={9} rotate={110} opacity={0.42} />

      <g fill="#ffffff">
        <circle cx="182" cy="42" r="1.4" opacity="0.7" />
        <circle cx="328" cy="28" r="1.1" opacity="0.55" />
        <circle cx="40" cy="44" r="1.2" opacity="0.5" />
        <circle cx="150" cy="28" r="1" opacity="0.45" />
      </g>
    </svg>
  )
}

/** Вертикальная композиция «луна и ветви сакуры» для боковой панели. */
export function SakuraSidebarArt({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 180 340" className={className} fill="none" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="ss-moon" cx="40%" cy="34%" r="78%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="52%" stopColor="#e9e9f0" />
          <stop offset="100%" stopColor="#b6b6c6" />
        </radialGradient>
        <radialGradient id="ss-halo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.3" />
          <stop offset="52%" stopColor="#ffffff" stopOpacity="0.09" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ss-branch" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#5f5f6d" />
          <stop offset="50%" stopColor="#aeaeBD" />
          <stop offset="100%" stopColor="#e9e9f1" />
        </linearGradient>
      </defs>

      <circle cx="124" cy="88" r="96" fill="url(#ss-halo)" />
      <circle cx="124" cy="88" r="46" fill="url(#ss-moon)" opacity="0.94" />
      <circle cx="124" cy="88" r="52" stroke="#ffffff" strokeOpacity="0.2" strokeDasharray="2 6" />
      <g fill="#8f8fa2" opacity="0.22">
        <circle cx="110" cy="73" r="7" />
        <circle cx="138" cy="101" r="9" />
        <circle cx="118" cy="109" r="4.5" />
      </g>

      <g stroke="url(#ss-branch)" strokeLinecap="round" fill="none">
        <path d="M-8 338 C 24 300 46 278 72 254 C 100 228 118 204 136 166 C 146 144 156 128 184 112" strokeWidth="7" />
        <path d="M72 254 C 68 220 58 190 48 160 C 42 140 44 120 52 102" strokeWidth="3.6" />
        <path d="M136 166 C 142 140 148 118 152 96" strokeWidth="2.8" />
        <path d="M136 166 C 152 178 164 194 184 202" strokeWidth="2.8" />
        <path d="M98 232 C 112 242 124 250 138 260" strokeWidth="2" />
      </g>
      <g stroke="#a7a7b6" strokeLinecap="round" fill="none" opacity="0.9">
        <path d="M40 286 C 40 270 40 256 36 242" strokeWidth="1.7" />
        <path d="M52 102 C 62 98 70 92 78 84" strokeWidth="1.7" />
        <path d="M108 216 C 102 204 96 194 86 186" strokeWidth="1.5" />
        <path d="M168 192 C 174 204 176 216 176 228" strokeWidth="1.4" />
      </g>

      <Flower x={48} y={158} size={25} rotate={10} />
      <Flower x={52} y={104} size={17} rotate={-26} opacity={0.9} fill="#dcdce6" />
      <Flower x={72} y={254} size={21} rotate={16} />
      <Flower x={98} y={230} size={15} rotate={-12} opacity={0.88} />
      <Flower x={136} y={166} size={25} rotate={-8} />
      <Flower x={152} y={98} size={18} rotate={24} opacity={0.92} />
      <Flower x={164} y={136} size={13} rotate={-18} opacity={0.82} fill="#e4e4ec" />
      <Flower x={166} y={196} size={14} rotate={14} />
      <Flower x={124} y={256} size={13} rotate={34} opacity={0.85} fill="#dcdce6" />
      <Flower x={30} y={288} size={18} rotate={-14} opacity={0.9} />
      <Flower x={78} y={84} size={12} rotate={40} opacity={0.78} fill="#e4e4ec" />

      <Bud x={62} y={200} size={4} rotate={-24} />
      <Bud x={82} y={128} size={3.8} rotate={24} />
      <Bud x={150} y={78} size={3.8} rotate={10} />
      <Bud x={174} y={214} size={4} rotate={120} />
      <Bud x={138} y={274} size={3.8} rotate={30} />

      <DriftingPetal x={98} y={120} size={11} rotate={30} opacity={0.55} />
      <DriftingPetal x={42} y={226} size={9} rotate={-40} opacity={0.5} />
      <DriftingPetal x={160} y={52} size={8} rotate={70} opacity={0.5} />
      <DriftingPetal x={84} y={304} size={10} rotate={15} opacity={0.45} />

      <g fill="#ffffff">
        <circle cx="36" cy="54" r="1.3" opacity="0.6" />
        <circle cx="80" cy="32" r="1" opacity="0.45" />
        <circle cx="164" cy="34" r="1.2" opacity="0.5" />
      </g>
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

type PetalSpec = { left: string; size: number; duration: number; delay: number; drift: number; opacity: number; tone: string; flutter: number }

const PETALS: PetalSpec[] = [
  { left: '2%', size: 18, duration: 20, delay: -3, drift: 16, opacity: 0.62, tone: '#ffffff', flutter: 3.8 },
  { left: '7%', size: 12, duration: 16, delay: -11, drift: 11, opacity: 0.5, tone: '#dedee7', flutter: 3.1 },
  { left: '12%', size: 22, duration: 25, delay: -7, drift: 21, opacity: 0.56, tone: '#f4f4f7', flutter: 4.6 },
  { left: '16%', size: 11, duration: 14, delay: -2, drift: 9, opacity: 0.44, tone: '#e9e9f0', flutter: 2.9 },
  { left: '21%', size: 16, duration: 19, delay: -15, drift: 14, opacity: 0.55, tone: '#ffffff', flutter: 3.6 },
  { left: '26%', size: 13, duration: 17, delay: -8, drift: 12, opacity: 0.48, tone: '#dedee7', flutter: 3.3 },
  { left: '31%', size: 21, duration: 24, delay: -19, drift: 19, opacity: 0.52, tone: '#f4f4f7', flutter: 4.4 },
  { left: '36%', size: 10, duration: 13, delay: -5, drift: 8, opacity: 0.42, tone: '#ffffff', flutter: 2.8 },
  { left: '41%', size: 17, duration: 21, delay: -12, drift: 16, opacity: 0.5, tone: '#ececf2', flutter: 3.9 },
  { left: '46%', size: 12, duration: 15, delay: -1, drift: -10, opacity: 0.46, tone: '#ffffff', flutter: 3.2 },
  { left: '51%', size: 19, duration: 23, delay: -17, drift: -15, opacity: 0.5, tone: '#f4f4f7', flutter: 4.1 },
  { left: '56%', size: 11, duration: 14, delay: -6, drift: -8, opacity: 0.43, tone: '#dedee7', flutter: 3.0 },
  { left: '61%', size: 23, duration: 27, delay: -21, drift: -20, opacity: 0.54, tone: '#ffffff', flutter: 4.8 },
  { left: '66%', size: 13, duration: 17, delay: -9, drift: -12, opacity: 0.48, tone: '#ececf2', flutter: 3.4 },
  { left: '71%', size: 17, duration: 20, delay: -14, drift: -17, opacity: 0.52, tone: '#f4f4f7', flutter: 3.7 },
  { left: '76%', size: 10, duration: 13, delay: -4, drift: -7, opacity: 0.4, tone: '#ffffff', flutter: 2.9 },
  { left: '81%', size: 20, duration: 23, delay: -18, drift: -19, opacity: 0.5, tone: '#f4f4f7', flutter: 4.2 },
  { left: '86%', size: 12, duration: 15, delay: -10, drift: -9, opacity: 0.46, tone: '#e9e9f0', flutter: 3.1 },
  { left: '91%', size: 16, duration: 19, delay: -16, drift: -13, opacity: 0.5, tone: '#ffffff', flutter: 3.5 },
  { left: '96%', size: 11, duration: 16, delay: -13, drift: -8, opacity: 0.42, tone: '#dedee7', flutter: 3.0 },
  { left: '14%', size: 15, duration: 22, delay: -20, drift: 24, opacity: 0.48, tone: '#ffffff', flutter: 3.8 },
  { left: '59%', size: 14, duration: 24, delay: -22, drift: 22, opacity: 0.46, tone: '#ececf2', flutter: 3.6 },
  { left: '34%', size: 9, duration: 18, delay: -10, drift: -14, opacity: 0.4, tone: '#ffffff', flutter: 3.2 },
  { left: '69%', size: 9, duration: 19, delay: -2, drift: 14, opacity: 0.4, tone: '#ffffff', flutter: 3.4 }
]

/** Летящие лепестки сакуры: падают сверху, покачиваясь и вращаясь. */
export function SakuraPetals(): JSX.Element {
  return (
    <div className="sakura-petals" aria-hidden="true">
      {PETALS.map((p, i) => (
        <span
          key={i}
          className="sakura-petal"
          style={
            {
              left: p.left,
              width: p.size,
              height: Math.round(p.size * 1.25),
              color: p.tone,
              '--petal-drift': `${p.drift}vw`,
              '--petal-opacity': p.opacity,
              animationDuration: `${p.duration}s`,
              animationDelay: `${p.delay}s`
            } as CSSProperties
          }
        >
          <span className="sakura-petal-inner" style={{ animationDuration: `${p.flutter}s` }}>
            <PetalGlyph className="h-full w-full" />
          </span>
        </span>
      ))}
    </div>
  )
}

/**
 * Ночная сцена: звёздное небо, падающие звёзды и летящие лепестки сакуры.
 * Слой декоративный и не перехватывает мышь.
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
      <SakuraPetals />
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
