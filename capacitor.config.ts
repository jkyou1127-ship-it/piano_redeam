import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.neonpiano.app',
  appName: 'Neon Piano',
  webDir: 'dist',
  backgroundColor: '#05060f',
  android: {
    // 건반 화면에서 시스템 글꼴 배율로 레이아웃이 깨지지 않게 한다
    zoomEnabled: false,
  },
}
export default config
