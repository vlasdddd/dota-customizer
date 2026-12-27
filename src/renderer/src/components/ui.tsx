import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, ImageOff, Info, Loader2, Star, X, XCircle } from 'lucide-react'
import type { SupportLevel } from '@shared/types'
import { cn, supportMeta } from '../lib/format'

/* ---------- Изображение с заглушкой и плавным появлением ---------- */

export function GameImage({
  src,
  alt,
  className,
  imgClassName,
  fallback,
  eager = false
}: {
  src?: string | null
  alt: string
  className?: string
  imgClassName?: string
  fallback?: ReactNode
  eager?: boolean
}): React.JSX.Element {
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>(src ? 'loading' : 'error')
  const imgRef = useRef<HTMLImageElement | null>(null)
  useEffect(() => {
    if (!src) {
      setState('error')
      return
    }
    setState('loading')
    // Картинка из памяти (dota-asset:// с Cache-Control) может завершить загрузку ещё до навешивания onLoad.
    // В этом случае onLoad уже не сработает — проверяем complete/naturalWidth вручную.
    const img = imgRef.current
    if (img && img.complete) setState(img.naturalWidth > 0 ? 'loaded' : 'error')
  }, [src])
  return (
    <div className={cn('relative overflow-hidden bg-ink-800', className)}>
      {state !== 'loaded' && (
        <div className="absolute inset-0 flex items-center justify-center text-slate-600">
          {state === 'error' ? fallback ?? <ImageOff className="h-6 w-6" strokeWidth={1.6} /> : <div className="h-full w-full animate-pulse bg-white/[0.03]" />}
        </div>
      )}
      {src && state !== 'error' && (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          draggable={false}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setState('loaded')}
          onError={() => setState('error')}
          className={cn(
            'h-full w-full transition-[opacity,transform] duration-500',
            state === 'loaded' ? 'opacity-100' : 'opacity-0',
            imgClassName ?? 'object-cover'
          )}
        />
      )}
    </div>
  )
}

/* ---------- Бейджи ---------- */

export function SupportBadge({ level, short = true, className }: { level: SupportLevel | undefined; short?: boolean; className?: string }): React.JSX.Element {
  const meta = supportMeta(level)
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold leading-none', className)}
      style={{ color: meta.text, background: meta.bg, border: `1px solid ${meta.border}` }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: meta.dot }} />
      {short ? meta.short : meta.label}
    </span>
  )
}

export function Pill({ children, tone = 'default', className }: { children: ReactNode; tone?: 'default' | 'ember' | 'mint' | 'danger' | 'sky' | 'violet'; className?: string }): React.JSX.Element {
  const tones: Record<string, string> = {
    default: 'bg-white/[0.055] text-slate-300 border-white/[0.07]',
    ember: 'bg-ember-500/12 text-ember-300 border-ember-500/25',
    mint: 'bg-mint-400/10 text-mint-400 border-mint-400/25',
    danger: 'bg-rose-450/10 text-rose-450 border-rose-450/25',
    sky: 'bg-sky-450/10 text-sky-450 border-sky-450/25',
    violet: 'bg-violet-450/10 text-violet-450 border-violet-450/25'
  }
  return <span className={cn('inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold leading-none', tones[tone], className)}>{children}</span>
}

/* ---------- Кнопка-избранное ---------- */

export function FavoriteButton({ active, onClick, className, size = 'md' }: { active: boolean; onClick: (e: React.MouseEvent) => void; className?: string; size?: 'sm' | 'md' }): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={active ? 'Убрать из избранного' : 'Добавить в избранное'}
      title={active ? 'Убрать из избранного' : 'Добавить в избранное'}
      onClick={(e) => { e.stopPropagation(); onClick(e) }}
      className={cn(
        'inline-flex items-center justify-center rounded-xl border backdrop-blur-md transition-all duration-200 active:scale-90',
        size === 'md' ? 'h-9 w-9' : 'h-8 w-8',
        active
          ? 'border-sakura-300/55 bg-sakura-400/25 text-ember-300 shadow-[0_4px_20px_-6px_rgba(244,95,153,0.65)]'
          : 'border-white/10 bg-black/35 text-slate-300 hover:border-sakura-200/35 hover:bg-black/55 hover:text-white',
        className
      )}
    >
      <Star className={cn(size === 'md' ? 'h-[17px] w-[17px]' : 'h-4 w-4', active && 'fill-amber-300')} strokeWidth={1.9} />
    </button>
  )
}

/* ---------- Модальное окно ---------- */

export function Modal({
  children,
  onClose,
  width = 'max-w-2xl',
  labelledBy,
  closeOnBackdrop = true
}: {
  children: ReactNode
  onClose?: () => void
  width?: string
  labelledBy?: string
  closeOnBackdrop?: boolean
}): React.JSX.Element {
  useEffect(() => {
    if (!onClose) return
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (closeOnBackdrop && onClose && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        className={cn('glass-strong animate-scale-in relative w-full overflow-hidden rounded-[28px] border border-sakura-200/[0.16] shadow-[0_46px_120px_-24px_rgba(0,0,0,0.95),0_0_60px_-30px_rgba(244,95,153,0.55),inset_0_1px_0_rgba(255,255,255,0.08)]', width)}
      >
        <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-[radial-gradient(620px_150px_at_50%_0%,rgba(255,134,180,0.2),transparent_70%)]" />
        <div className="pointer-events-none absolute -right-16 -top-20 h-52 w-52 rounded-full bg-moon-400/15 blur-3xl" />
        <div className="relative">{children}</div>
      </div>
    </div>,
    document.body
  )
}

export function ModalClose({ onClick }: { onClick: () => void }): React.JSX.Element {
  return (
    <button type="button" onClick={onClick} aria-label="Закрыть" className="btn btn-ghost btn-icon !rounded-xl text-slate-400 hover:text-white">
      <X className="h-[18px] w-[18px]" />
    </button>
  )
}

/* ---------- Уведомления ---------- */

export interface ToastItem {
  id: number
  tone: 'success' | 'error' | 'info'
  title: string
  message?: string
  actionLabel?: string
  onAction?: () => void
}

export function ToastStack({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }): React.JSX.Element {
  return (
    <div className="pointer-events-none fixed right-6 top-14 z-[120] flex w-[380px] max-w-[calc(100vw-48px)] flex-col gap-2.5">
      {toasts.map((toast) => {
        const Icon = toast.tone === 'success' ? CheckCircle2 : toast.tone === 'error' ? XCircle : Info
        const color = toast.tone === 'success' ? 'text-mint-400' : toast.tone === 'error' ? 'text-rose-450' : 'text-sky-450'
        return (
          <div
            key={toast.id}
            className="glass-strong animate-toast-in pointer-events-auto flex items-start gap-3 rounded-2xl border border-sakura-200/[0.14] p-4 shadow-[0_24px_60px_-18px_rgba(0,0,0,0.9),0_0_30px_-18px_rgba(244,95,153,0.45)]"
          >
            <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', color)} strokeWidth={2} />
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-bold text-white">{toast.title}</div>
              {toast.message && <div className="mt-0.5 text-xs leading-relaxed text-slate-400">{toast.message}</div>}
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => { toast.onAction?.(); onDismiss(toast.id) }}
                  className="mt-2 text-xs font-bold text-ember-400 transition-colors hover:text-ember-300"
                >
                  {toast.actionLabel} →
                </button>
              )}
            </div>
            <button type="button" onClick={() => onDismiss(toast.id)} className="rounded-lg p-1 text-slate-500 transition-colors hover:bg-white/5 hover:text-white" aria-label="Закрыть уведомление">
              <X className="h-4 w-4" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

/* ---------- Прочее ---------- */

export function Spinner({ className }: { className?: string }): React.JSX.Element {
  return <Loader2 className={cn('h-5 w-5 animate-spin text-sakura-300', className)} strokeWidth={2.2} />
}

export function EmptyState({
  icon,
  title,
  description,
  action
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}): React.JSX.Element {
  return (
    <div className="panel flex min-h-[380px] flex-col items-center justify-center px-8 py-14 text-center">
      <div className="relative mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-sakura-300/20 bg-sakura-400/[0.07] text-sakura-300">
        <div className="absolute inset-0 rounded-2xl bg-sakura-500/15 blur-xl" />
        <span className="relative">{icon}</span>
      </div>
      <h3 className="text-lg font-extrabold tracking-tight text-white">{title}</h3>
      <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-slate-400">{description}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  )
}

export function Callout({ tone = 'info', children, className }: { tone?: 'info' | 'warn' | 'danger' | 'ok'; children: ReactNode; className?: string }): React.JSX.Element {
  const map = {
    info: { border: 'border-sky-450/20', bg: 'bg-sky-450/[0.055]', text: 'text-sky-450', Icon: Info },
    warn: { border: 'border-amber-400/25', bg: 'bg-amber-400/[0.06]', text: 'text-amber-300', Icon: AlertTriangle },
    danger: { border: 'border-rose-450/25', bg: 'bg-rose-450/[0.06]', text: 'text-rose-450', Icon: AlertTriangle },
    ok: { border: 'border-mint-400/22', bg: 'bg-mint-400/[0.055]', text: 'text-mint-400', Icon: CheckCircle2 }
  }[tone]
  const Icon = map.Icon
  return (
    <div className={cn('flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs leading-relaxed', map.border, map.bg, 'text-slate-300', className)}>
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', map.text)} strokeWidth={2} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function SkeletonCard({ className }: { className?: string }): React.JSX.Element {
  return (
    <div className={cn('overflow-hidden rounded-2xl border border-white/[0.05] bg-ink-875', className)}>
      <div className="skeleton aspect-[16/10] w-full rounded-none" />
      <div className="space-y-2 p-3.5">
        <div className="skeleton h-3.5 w-3/4" />
        <div className="skeleton h-3 w-1/2" />
      </div>
    </div>
  )
}
