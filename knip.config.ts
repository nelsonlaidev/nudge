import type { KnipConfig } from 'knip'

const config: KnipConfig = {
  entry: ['src/server/nitro-plugin.ts'],
  ignore: ['src/components/ui/**'],
}

export default config
