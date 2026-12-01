import { create } from 'zustand'
import { UserSession } from '../types'

interface AuthState {
  session: UserSession | null
  setSession: (s: UserSession | null) => void
  logout: () => Promise<void>
}

export const useAuthStore = create<AuthState>((set, get) => ({
  session: null,
  setSession: (session) => set({ session }),
  logout: async () => {
    const token = get().session?.token
    if (token) {
      await window.api.auth.logout(token)
    }
    set({ session: null })
  },
}))
