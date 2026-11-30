import type { RemindApi, AuthenticatorApi, VaultApi } from '../preload/index'

declare global {
  interface Window {
    remind: RemindApi
    authenticator: AuthenticatorApi
    vault: VaultApi
  }
}

export {}
