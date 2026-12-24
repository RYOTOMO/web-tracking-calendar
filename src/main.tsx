import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { I18nProvider } from './lib/i18n'
import './index.css'
// 自托管字体样式必须在 index.css 之后加载，才能覆盖 :root 的 font-family。
import './fonts.css'
// Nunito Variable：日历打卡数字专用的圆润变量字体。包内未提供 latin-wght.css，按约定回退到 wght.css；
// 浏览器会按 unicode-range 只下载页面实际用到的 latin 分片。
import '@fontsource-variable/nunito/wght.css'

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Root element #root not found')
}

createRoot(rootElement).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
)
