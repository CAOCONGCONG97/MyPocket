import type { RemindApi, AuthenticatorApi, VaultApi, NotesApi, ClipboardHistoryApi } from '../preload/index'

declare global {
  interface Window {
    remind: RemindApi
    authenticator: AuthenticatorApi
    vault: VaultApi
    notes: NotesApi
    clipboardHistory: ClipboardHistoryApi
  }
}

export {}
