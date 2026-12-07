import { create } from "zustand"

/**
 * Step-up (re-)authentication for sensitive operations.
 * The backend decides which endpoints need it and answers 403 STEP_UP_REQUIRED;
 * the API client then calls request(), which opens the MFA dialog and resolves with a short-lived token.
 */
interface StepUpState {
  token: string | null
  expiresAt: number
  open: boolean
  action?: string
  pending: { resolve: (t: string) => void; reject: (e: Error) => void }[]
  request: (action?: string) => Promise<string>
  complete: (token: string, expiresAt: string) => void
  cancel: () => void
  valid: () => string | null
  clear: () => void
}

export const useStepUp = create<StepUpState>((set, get) => ({
  token: null,
  expiresAt: 0,
  open: false,
  pending: [],
  request: (action) =>
    new Promise<string>((resolve, reject) => {
      const t = get().valid()
      if (t) return resolve(t)
      set((s) => ({ open: true, action: action ?? s.action, pending: [...s.pending, { resolve, reject }] }))
    }),
  complete: (token, expiresAt) => {
    get().pending.forEach((p) => p.resolve(token))
    set({ token, expiresAt: new Date(expiresAt).getTime(), open: false, pending: [], action: undefined })
  },
  cancel: () => {
    get().pending.forEach((p) => p.reject(new Error("Verification cancelled")))
    set({ open: false, pending: [], action: undefined })
  },
  valid: () => {
    const { token, expiresAt } = get()
    return token && expiresAt - Date.now() > 5_000 ? token : null
  },
  clear: () => set({ token: null, expiresAt: 0 }),
}))
