import { create } from 'zustand'

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'error'
  action?: { label: string; run: () => void }
}

export const useToasts = create<{ toasts: readonly Toast[] }>()(() => ({ toasts: [] }))

let nextId = 1

export function dismissToast(id: number): void {
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}

export function showToast(message: string, options: Partial<Pick<Toast, 'tone' | 'action'>> = {}) {
  const toast: Toast = { id: nextId++, message, tone: 'info', ...options }
  useToasts.setState((s) => ({
    // The same problem twice is still one message.
    toasts: [...s.toasts.filter((t) => t.message !== message), toast].slice(-3),
  }))
  setTimeout(() => dismissToast(toast.id), toast.action || toast.tone === 'error' ? 8000 : 2600)
}
