import { useEffect, useRef } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

type B = ButtonHTMLAttributes<HTMLButtonElement>
export const Primary = ({ className = '', ...p }: B) => (
  <button type="button" {...p} className={`min-h-12 px-5 rounded-full bg-teal text-white font-semibold text-[15px] flex items-center justify-center gap-2 disabled:opacity-45 ${className}`} />
)
export const Ghost = ({ className = '', ...p }: B) => (
  <button type="button" {...p} className={`min-h-11 px-4 rounded-full border border-line bg-white text-ink font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-45 ${className}`} />
)
export const IconBtn = ({ label, className = '', ...p }: B & { label: string }) => (
  <button type="button" aria-label={label} title={label} {...p} className={`h-11 w-11 shrink-0 rounded-full flex items-center justify-center text-ink-soft hover:bg-ground disabled:opacity-30 ${className}`} />
)
export const Chip = ({ on, className = '', ...p }: B & { on?: boolean }) => (
  <button type="button" aria-pressed={on} {...p} className={`h-10 px-4 rounded-full text-sm whitespace-nowrap shrink-0 border ${on ? 'bg-teal border-teal text-white font-semibold' : 'bg-white border-line text-ink'} ${className}`} />
)
export const Chips = ({ children, label }: { children: ReactNode; label: string }) => (
  <div role="group" aria-label={label} className="flex gap-2 shrink-0 overflow-x-auto -mx-4 px-4 py-0.5 [scrollbar-width:none]">{children}</div>
)
export const Field = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => (
  <label className="flex flex-col gap-1.5 text-sm font-semibold min-w-0">
    {label}
    {children}
    {hint && <span className="font-normal text-xs text-ink-soft">{hint}</span>}
  </label>
)
export const inputCls = 'h-12 w-full min-w-0 rounded-xl border border-line bg-white px-3.5 text-base font-normal text-ink'
export const Note = ({ children, bad }: { children: ReactNode; bad?: boolean }) => (
  <p role={bad ? 'alert' : undefined} className={`rounded-xl p-4 text-sm ${bad ? 'bg-danger-soft text-danger' : 'bg-ground text-ink-soft'}`}>{children}</p>
)

// Vollbild auf dem Handy, Fenster auf dem Desktop. Fokus bleibt drin, Escape schließt.
export function Overlay({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current()
      if (e.key !== 'Tab' || !ref.current) return
      const f = [...ref.current.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,textarea,a[href]')].filter((x) => x.offsetParent)
      const first = f[0]
      const last = f[f.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      before?.focus?.()
    }
  }, [])
  return (
    <div className="fixed inset-0 z-40 lg:bg-night/50 lg:flex lg:items-center lg:justify-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="h-full lg:h-auto lg:max-h-[88vh] w-full lg:w-[520px] bg-white lg:rounded-2xl flex flex-col outline-none overflow-hidden">
        <div className="flex items-center gap-1 px-2 border-b border-line shrink-0 pt-[env(safe-area-inset-top)]">
          <IconBtn label="Zurück" onClick={onClose} className="lg:hidden"><ArrowLeft size={20} /></IconBtn>
          <h2 className="font-display font-bold text-lg flex-1 truncate py-3.5 lg:pl-3">{title}</h2>
          <IconBtn label="Schließen" onClick={onClose} className="max-lg:hidden"><X size={20} /></IconBtn>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 flex flex-col gap-4 [&>*]:shrink-0">{children}</div>
        {footer && <div className="shrink-0 border-t border-line p-3 pb-[calc(12px+env(safe-area-inset-bottom))] flex gap-2">{footer}</div>}
      </div>
    </div>
  )
}
