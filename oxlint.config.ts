import { defineConfig, paraglide, react, tailwindcss } from '@nelsonlaidev/oxlint-config'

export default defineConfig({
  overrides: [react(), tailwindcss(), paraglide()],
  settings: {
    'better-tailwindcss': {
      entryPoint: './src/styles/index.css',
    },
  },
})
