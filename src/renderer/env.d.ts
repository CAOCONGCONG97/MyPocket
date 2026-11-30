import type { RemindApi, AuthenticatorApi, VaultApi, NotesApi } from '../preload/index'

declare global {
  interface Window {
    remind: RemindApi
    authenticator: AuthenticatorApi
    vault: VaultApi
    notes: NotesApi
  }
}

export {}
