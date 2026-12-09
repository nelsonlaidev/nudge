import tailwindcss from '@tailwindcss/vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { varlockVitePlugin } from '@varlock/vite-integration'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  ssr: {
    external: ['better-sqlite3'],
  },
  plugins: [
    varlockVitePlugin(),
    tailwindcss(),
    devtools(),
    tanstackStart(),
    nitro({
      plugins: ['./src/server/nitro-plugin.ts'],
      traceDeps: ['better-sqlite3'],
    }),
    viteReact({ compiler: true }),
  ],
})
