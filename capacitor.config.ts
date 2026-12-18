import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.colleger.app',
  appName: 'VibeFrames',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    // No Android localhost bridge required; fully local assets.
    androidScheme: 'https',
  },
}

export default config
