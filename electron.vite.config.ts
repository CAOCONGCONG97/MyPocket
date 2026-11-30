import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts')
        }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: {
      rollupOptions: {
        input: {
          overlay: resolve(__dirname, 'src/renderer/overlay/index.html'),
          settings: resolve(__dirname, 'src/renderer/settings/index.html'),
          setup: resolve(__dirname, 'src/renderer/setup/index.html'),
          shutdown: resolve(__dirname, 'src/renderer/shutdown/index.html'),
          prerest: resolve(__dirname, 'src/renderer/prerest/index.html'),
          onboarding: resolve(__dirname, 'src/renderer/onboarding/index.html'),
          authenticator: resolve(__dirname, 'src/renderer/authenticator/index.html'),
          'auth-capture': resolve(__dirname, 'src/renderer/auth-capture/index.html'),
          vault: resolve(__dirname, 'src/renderer/vault/index.html'),
          notes: resolve(__dirname, 'src/renderer/notes/index.html'),
          clipboard: resolve(__dirname, 'src/renderer/clipboard/index.html'),
          devbox: resolve(__dirname, 'src/renderer/devbox/index.html')
        }
      }
    }
  }
})
