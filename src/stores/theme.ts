import { defineStore } from 'pinia'
import { ref } from 'vue'
import { themePresets, type ThemePreset } from '@/config/themes'

const STORAGE_KEY = 'app-theme'

const DEFAULT_PRESET = themePresets[0] as ThemePreset

export const useThemeStore = defineStore('theme', () => {
  /** 当前主题 ID */
  const currentThemeId = ref<string>(DEFAULT_PRESET.id)

  /** 当前主题预设 */
  const currentTheme = ref<ThemePreset>(DEFAULT_PRESET)

  /** 所有可用预设 */
  const presets = themePresets

  /** 应用主题到 DOM */
  function applyTheme(preset: ThemePreset) {
    const root = document.documentElement
    // 设置 data-theme 属性（FlyonUI 需要）
    root.setAttribute('data-theme', 'light')
    // 同步浏览器原生控件配色（滚动条、输入框、自动填充）
    root.style.setProperty('color-scheme', preset.mode)
    // 覆盖 CSS 变量
    for (const [key, value] of Object.entries(preset.vars)) {
      root.style.setProperty(key, value)
    }
    // 页面底色
    root.style.setProperty('--page-bg', preset.pageBg)
    document.body.style.backgroundColor = preset.pageBg
    // 移动端状态栏/浏览器工具栏配色
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'theme-color'
      document.head.appendChild(meta)
    }
    meta.content = preset.pageBg
  }

  /** 切换主题 */
  function setTheme(themeId: string) {
    const preset = themePresets.find(p => p.id === themeId)
    if (!preset) return
    currentThemeId.value = themeId
    currentTheme.value = preset
    applyTheme(preset)
    try {
      localStorage.setItem(STORAGE_KEY, themeId)
    } catch {
      // 隐私模式下 localStorage 可能不可写，主题仍在当前会话生效
    }
  }

  /** 从 localStorage 恢复（在应用挂载前调用） */
  function initTheme() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (saved && themePresets.some(p => p.id === saved)) {
        setTheme(saved)
        return
      }
    } catch {
      // 忽略读取失败，回退默认主题
    }
    currentThemeId.value = DEFAULT_PRESET.id
    currentTheme.value = DEFAULT_PRESET
    applyTheme(DEFAULT_PRESET)
  }

  return {
    currentThemeId,
    currentTheme,
    presets,
    setTheme,
    initTheme,
  }
})
