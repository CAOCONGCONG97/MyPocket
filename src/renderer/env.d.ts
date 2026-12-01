import type { PocketApi, AuthenticatorApi, VaultApi, NotesApi, ClipboardHistoryApi } from '../preload/index'

declare global {
  interface Window {
    pocket: PocketApi
    authenticator: AuthenticatorApi
    vault: VaultApi
    notes: NotesApi
    clipboardHistory: ClipboardHistoryApi
  }
}

export {}
