import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

/**
 * 国际化：全 UI 文案抽离到本文件，支持 English / Deutsch / 日本語。
 * 语言选择持久化在 localStorage（wt_lang），后续可迁移到后端用户设置。
 */

export type Lang = 'en' | 'de' | 'ja'

export const LANG_STORAGE_KEY = 'wt_lang'

/** Intl 使用的 locale（影响月份、星期等格式）。 */
export const LOCALES: Record<Lang, string> = {
  en: 'en-US',
  de: 'de-DE',
  ja: 'ja-JP',
}

/** 各语言的自称（语言选项永远用母语显示，方便用户识别）。 */
export const LANGUAGE_NATIVE_NAMES: Record<Lang, string> = {
  en: 'English',
  de: 'Deutsch',
  ja: '日本語',
}

export const SUPPORTED_LANGS: readonly Lang[] = ['en', 'de', 'ja']

const en = {
  'app.name': 'Web Tracking',
  // 登录 / 注册
  'auth.signIn': 'Sign in',
  'auth.createAccount': 'Create account',
  'auth.username': 'Username',
  'auth.password': 'Password',
  'auth.confirmPassword': 'Confirm password',
  'auth.uploadAvatar': 'Upload avatar',
  'auth.avatarPreview': 'Avatar preview',
  'auth.userAvatar': 'User avatar',
  'auth.quickJump': 'Quick jump',
  'auth.viewReadme': 'View README',
  'auth.errUsernameRequired': 'Username is required',
  'auth.errPasswordRequired': 'Password is required',
  'auth.errUsernameExists': 'Username already exists',
  'auth.errConfirmPassword': 'Confirm your password',
  'auth.errPasswordsMismatch': 'Passwords do not match',
  'auth.noticeIncorrect': 'Incorrect username or password',
  'auth.noticeTooMany': 'Too many attempts, try again later',
  'auth.noticeImagesOnly': 'Images only',
  'auth.noticeImageTooBig': 'Image must be under 1.5MB',
  'auth.noticeReadFailed': 'Failed to read image',
  'auth.noticeSignInFailed': 'Sign in failed, please retry',
  'auth.noticeSignUpFailed': 'Sign up failed, please retry',
  // 通用
  'common.cancel': 'Cancel',
  'common.create': 'Create',
  'common.save': 'Save',
  'common.loading': 'Loading…',
  'common.close': 'Close',
  // 主应用
  'app.trackers': 'Trackers',
  'app.newTracker': 'New tracker',
  'app.manageTrackers': 'Manage trackers',
  'app.done': 'Done',
  'app.deleteTracker': 'Delete tracker',
  'app.noTrackers': 'No trackers yet',
  'app.createOne': 'Create one',
  'app.nextMonth': 'Next month',
  'app.prevMonth': 'Previous month',
  'app.addCheckIn': 'Add one check-in',
  'app.removeCheckIn': 'Remove one check-in',
  'app.checkIn': 'check-in',
  'app.checkIns': 'check-ins',
  'app.trackerDashboard': 'Tracker dashboard',
  'app.showHeatmap': 'Show heatmap',
  'app.showCalendar': 'Show calendar',
  // 热图（跟随当前 tracker 的全部历史）
  'heatmap.title': 'Check-in heatmap',
  'heatmap.summaryZero': 'No check-ins yet',
  'heatmap.summaryOne': '1 check-in in total',
  'heatmap.summaryOther': '{count} check-ins in total',
  'heatmap.countZero': 'No check-ins',
  'heatmap.countOne': '1 check-in',
  'heatmap.countOther': '{count} check-ins',
  'heatmap.scrollLabel': 'Check-in history',
  'heatmap.less': 'Less',
  'heatmap.more': 'More',
  // 头像菜单 / 用户切换
  'menu.account': 'Account',
  'menu.accountMenu': 'Account menu',
  'menu.switchUser': 'Switch user',
  'menu.settings': 'Settings',
  'menu.manageTabs': 'Manage tabs',
  'menu.signOut': 'Sign out',
  'menu.failedLoadUsers': 'Failed to load users',
  'menu.failedSwitch': 'Failed to switch user',
  'menu.deviceNotTrusted': 'Device not trusted',
  'menu.userNotFound': 'User not found',
  'menu.noUsers': 'No users yet',
  'menu.userManagement': 'User management',
  // 新建 / 编辑弹层
  'popover.title': 'Title',
  'popover.color': 'Color',
  'popover.dailyScale': 'Daily scale',
  'popover.newTracker': 'New tracker',
  'popover.editTracker': 'Edit tracker',
  // Daily scale 三档
  'scale.light': 'Light',
  'scale.standard': 'Standard',
  'scale.frequent': 'Frequent',
  // 设置
  'settings.title': 'Settings',
  'settings.general': 'General',
  'settings.language': 'Language',
  'settings.languageDesc': 'Choose the language used across the app.',
  // API / 后端错误
  'api.networkError': 'Network error, please retry',
  'api.invalidResponse': 'Invalid response from server',
  'api.requestFailed': 'Request failed',
  'api.errUsernameTooLong': 'Username is too long',
  'api.errPasswordTooLong': 'Password is too long',
  'api.errCredentialsRequired': 'Username and password are required',
  'api.errInvalidRequest': 'Invalid request',
  'api.errUnsupportedImage': 'Unsupported image type (JPEG, PNG, GIF, WebP only)',
  'api.errInvalidAvatar': 'Invalid avatar image',
  'api.errNotAuthenticated': 'Not signed in, please sign in again',
  'api.errSwitchDisabled': 'Switching users is disabled on this device',
  'api.errForbidden': 'Request blocked',
  'api.errInternal': 'Server error, please retry',
}

const de: typeof en = {
  'app.name': 'Web Tracking',
  'auth.signIn': 'Anmelden',
  'auth.createAccount': 'Konto erstellen',
  'auth.username': 'Benutzername',
  'auth.password': 'Passwort',
  'auth.confirmPassword': 'Passwort bestätigen',
  'auth.uploadAvatar': 'Avatar hochladen',
  'auth.avatarPreview': 'Avatar-Vorschau',
  'auth.userAvatar': 'Benutzer-Avatar',
  'auth.quickJump': 'Schnellzugriff',
  'auth.viewReadme': 'README ansehen',
  'auth.errUsernameRequired': 'Benutzername ist erforderlich',
  'auth.errPasswordRequired': 'Passwort ist erforderlich',
  'auth.errUsernameExists': 'Benutzername existiert bereits',
  'auth.errConfirmPassword': 'Bitte Passwort bestätigen',
  'auth.errPasswordsMismatch': 'Passwörter stimmen nicht überein',
  'auth.noticeIncorrect': 'Benutzername oder Passwort ist falsch',
  'auth.noticeTooMany': 'Zu viele Versuche, bitte später erneut versuchen',
  'auth.noticeImagesOnly': 'Nur Bilder erlaubt',
  'auth.noticeImageTooBig': 'Bild muss kleiner als 1,5 MB sein',
  'auth.noticeReadFailed': 'Bild konnte nicht gelesen werden',
  'auth.noticeSignInFailed': 'Anmeldung fehlgeschlagen, bitte erneut versuchen',
  'auth.noticeSignUpFailed': 'Registrierung fehlgeschlagen, bitte erneut versuchen',
  'common.cancel': 'Abbrechen',
  'common.create': 'Erstellen',
  'common.save': 'Speichern',
  'common.loading': 'Wird geladen…',
  'common.close': 'Schließen',
  'app.trackers': 'Tracker',
  'app.newTracker': 'Neuer Tracker',
  'app.manageTrackers': 'Tracker verwalten',
  'app.done': 'Fertig',
  'app.deleteTracker': 'Tracker löschen',
  'app.noTrackers': 'Noch keine Tracker',
  'app.createOne': 'Jetzt erstellen',
  'app.nextMonth': 'Nächster Monat',
  'app.prevMonth': 'Vorheriger Monat',
  'app.addCheckIn': 'Einen Check-in hinzufügen',
  'app.removeCheckIn': 'Einen Check-in entfernen',
  'app.checkIn': 'Check-in',
  'app.checkIns': 'Check-ins',
  'app.trackerDashboard': 'Tracker-Übersicht',
  'app.showHeatmap': 'Heatmap anzeigen',
  'app.showCalendar': 'Kalender anzeigen',
  'heatmap.title': 'Check-in-Heatmap',
  'heatmap.summaryZero': 'Noch keine Check-ins',
  'heatmap.summaryOne': '1 Check-in insgesamt',
  'heatmap.summaryOther': '{count} Check-ins insgesamt',
  'heatmap.countZero': 'Keine Check-ins',
  'heatmap.countOne': '1 Check-in',
  'heatmap.countOther': '{count} Check-ins',
  'heatmap.scrollLabel': 'Check-in-Verlauf',
  'heatmap.less': 'Weniger',
  'heatmap.more': 'Mehr',
  'menu.account': 'Konto',
  'menu.accountMenu': 'Kontomenü',
  'menu.switchUser': 'Benutzer wechseln',
  'menu.settings': 'Einstellungen',
  'menu.manageTabs': 'Tabs verwalten',
  'menu.signOut': 'Abmelden',
  'menu.failedLoadUsers': 'Benutzer konnten nicht geladen werden',
  'menu.failedSwitch': 'Benutzerwechsel fehlgeschlagen',
  'menu.deviceNotTrusted': 'Dieses Gerät ist nicht vertrauenswürdig',
  'menu.userNotFound': 'Benutzer nicht gefunden',
  'menu.noUsers': 'Noch keine Benutzer',
  'menu.userManagement': 'Benutzerverwaltung',
  'popover.title': 'Titel',
  'popover.color': 'Farbe',
  'popover.dailyScale': 'Tages-Skala',
  'popover.newTracker': 'Neuer Tracker',
  'popover.editTracker': 'Tracker bearbeiten',
  'scale.light': 'Leicht',
  'scale.standard': 'Standard',
  'scale.frequent': 'Häufig',
  'settings.title': 'Einstellungen',
  'settings.general': 'Allgemein',
  'settings.language': 'Sprache',
  'settings.languageDesc': 'Sprache der Benutzeroberfläche wählen.',
  'api.networkError': 'Netzwerkfehler, bitte erneut versuchen',
  'api.invalidResponse': 'Ungültige Antwort vom Server',
  'api.requestFailed': 'Anfrage fehlgeschlagen',
  'api.errUsernameTooLong': 'Benutzername ist zu lang',
  'api.errPasswordTooLong': 'Passwort ist zu lang',
  'api.errCredentialsRequired': 'Benutzername und Passwort sind erforderlich',
  'api.errInvalidRequest': 'Ungültige Anfrage',
  'api.errUnsupportedImage': 'Nicht unterstütztes Bildformat (nur JPEG, PNG, GIF, WebP)',
  'api.errInvalidAvatar': 'Ungültiges Avatar-Bild',
  'api.errNotAuthenticated': 'Nicht angemeldet, bitte erneut anmelden',
  'api.errSwitchDisabled': 'Benutzerwechsel ist auf diesem Gerät deaktiviert',
  'api.errForbidden': 'Anfrage blockiert',
  'api.errInternal': 'Serverfehler, bitte erneut versuchen',
}

const ja: typeof en = {
  'app.name': 'Web Tracking',
  'auth.signIn': 'ログイン',
  'auth.createAccount': 'アカウント作成',
  'auth.username': 'ユーザー名',
  'auth.password': 'パスワード',
  'auth.confirmPassword': 'パスワード（確認）',
  'auth.uploadAvatar': 'アバターをアップロード',
  'auth.avatarPreview': 'アバターのプレビュー',
  'auth.userAvatar': 'ユーザーアバター',
  'auth.quickJump': 'クイックジャンプ',
  'auth.viewReadme': 'READMEを見る',
  'auth.errUsernameRequired': 'ユーザー名を入力してください',
  'auth.errPasswordRequired': 'パスワードを入力してください',
  'auth.errUsernameExists': 'このユーザー名は既に使われています',
  'auth.errConfirmPassword': 'パスワードを再入力してください',
  'auth.errPasswordsMismatch': 'パスワードが一致しません',
  'auth.noticeIncorrect': 'ユーザー名またはパスワードが間違っています',
  'auth.noticeTooMany': '試行回数が多すぎます。しばらくしてからもう一度お試しください',
  'auth.noticeImagesOnly': '画像ファイルのみアップロードできます',
  'auth.noticeImageTooBig': '画像サイズは1.5MB以下にしてください',
  'auth.noticeReadFailed': '画像の読み込みに失敗しました',
  'auth.noticeSignInFailed': 'ログインに失敗しました。もう一度お試しください',
  'auth.noticeSignUpFailed': '登録に失敗しました。もう一度お試しください',
  'common.cancel': 'キャンセル',
  'common.create': '作成',
  'common.save': '保存',
  'common.loading': '読み込み中…',
  'common.close': '閉じる',
  'app.trackers': 'トラッカー',
  'app.newTracker': '新しいトラッカー',
  'app.manageTrackers': 'トラッカーを管理',
  'app.done': '完了',
  'app.deleteTracker': 'トラッカーを削除',
  'app.noTrackers': 'トラッカーがまだありません',
  'app.createOne': '作成する',
  'app.nextMonth': '翌月',
  'app.prevMonth': '前月',
  'app.addCheckIn': 'チェックインを1回追加',
  'app.removeCheckIn': 'チェックインを1回減らす',
  'app.checkIn': 'チェックイン',
  'app.checkIns': 'チェックイン',
  'app.trackerDashboard': 'トラッカーダッシュボード',
  'app.showHeatmap': 'ヒートマップを表示',
  'app.showCalendar': 'カレンダーを表示',
  'heatmap.title': 'チェックイン ヒートマップ',
  'heatmap.summaryZero': 'まだチェックインがありません',
  'heatmap.summaryOne': '合計 1 回のチェックイン',
  'heatmap.summaryOther': '合計 {count} 回のチェックイン',
  'heatmap.countZero': 'チェックインなし',
  'heatmap.countOne': '1 回のチェックイン',
  'heatmap.countOther': '{count} 回のチェックイン',
  'heatmap.scrollLabel': 'チェックイン履歴',
  'heatmap.less': '少ない',
  'heatmap.more': '多い',
  'menu.account': 'アカウント',
  'menu.accountMenu': 'アカウントメニュー',
  'menu.switchUser': 'ユーザーを切り替え',
  'menu.settings': '設定',
  'menu.manageTabs': 'タブを管理',
  'menu.signOut': 'ログアウト',
  'menu.failedLoadUsers': 'ユーザーの読み込みに失敗しました',
  'menu.failedSwitch': 'ユーザーの切り替えに失敗しました',
  'menu.deviceNotTrusted': 'このデバイスは信頼されていません',
  'menu.userNotFound': 'ユーザーが見つかりません',
  'menu.noUsers': 'ユーザーがいません',
  'menu.userManagement': 'ユーザー管理',
  'popover.title': 'タイトル',
  'popover.color': '色',
  'popover.dailyScale': 'デイリースケール',
  'popover.newTracker': '新しいトラッカー',
  'popover.editTracker': 'トラッカーを編集',
  'scale.light': 'ライト',
  'scale.standard': '標準',
  'scale.frequent': '頻繁',
  'settings.title': '設定',
  'settings.general': '一般',
  'settings.language': '言語',
  'settings.languageDesc': 'アプリ全体で使用する言語を選択します。',
  'api.networkError': 'ネットワークエラーです。もう一度お試しください',
  'api.invalidResponse': 'サーバーからの応答が不正です',
  'api.requestFailed': 'リクエストに失敗しました',
  'api.errUsernameTooLong': 'ユーザー名が長すぎます',
  'api.errPasswordTooLong': 'パスワードが長すぎます',
  'api.errCredentialsRequired': 'ユーザー名とパスワードを入力してください',
  'api.errInvalidRequest': '無効なリクエストです',
  'api.errUnsupportedImage': '対応していない画像形式です（JPEG・PNG・GIF・WebPのみ）',
  'api.errInvalidAvatar': '無効なアバター画像です',
  'api.errNotAuthenticated': 'ログインしていません。もう一度ログインしてください',
  'api.errSwitchDisabled': 'このデバイスではユーザーの切り替えが無効になっています',
  'api.errForbidden': 'リクエストがブロックされました',
  'api.errInternal': 'サーバーエラーです。もう一度お試しください',
}

const TRANSLATIONS: Record<Lang, typeof en> = { en, de, ja }

export type TKey = keyof typeof en

interface I18nContextValue {
  lang: Lang
  setLang: (lang: Lang) => void
  /** 取翻译；缺失时回退英文，再缺失返回 key 本身。 */
  t: (key: TKey) => string
  /** 当前语言对应的 Intl locale。 */
  locale: string
}

const I18nContext = createContext<I18nContextValue | null>(null)

/** 在非组件环境（api.ts 等）里读取当前语言。 */
export function getSavedLang(): Lang {
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY)
    if (saved === 'en' || saved === 'de' || saved === 'ja') return saved
  } catch {
    // ignore
  }
  return 'en'
}

/** 非组件环境使用的翻译函数（读取当前持久化语言）。 */
export function translateKey(key: TKey, lang: Lang = getSavedLang()): string {
  return TRANSLATIONS[lang][key] ?? TRANSLATIONS.en[key] ?? key
}

/**
 * 后端错误文案（英文）到翻译键的映射。
 * 界面显示错误时统一经过 translateServerMessage，保证不会漏出英文后端文案。
 */
const SERVER_MESSAGE_KEYS: Record<string, TKey> = {
  'Username is required': 'auth.errUsernameRequired',
  'Username is too long': 'api.errUsernameTooLong',
  'Password is required': 'auth.errPasswordRequired',
  'Password is too long': 'api.errPasswordTooLong',
  'Username and password are required': 'api.errCredentialsRequired',
  'Invalid request body': 'api.errInvalidRequest',
  'Invalid multipart form': 'api.errInvalidRequest',
  'Avatar too large (max 1.5MB)': 'auth.noticeImageTooBig',
  'Unsupported image type (allowed: JPEG, PNG, GIF, WebP)':
    'api.errUnsupportedImage',
  'Avatar file is empty': 'api.errInvalidAvatar',
  'Invalid avatar upload': 'api.errInvalidAvatar',
  'Failed to read avatar': 'api.errInvalidAvatar',
  'Username already exists': 'auth.errUsernameExists',
  'Too many attempts, try again later': 'auth.noticeTooMany',
  'Incorrect username or password': 'auth.noticeIncorrect',
  'Not authenticated': 'api.errNotAuthenticated',
  'Trusted switch is disabled': 'api.errSwitchDisabled',
  'Device not trusted': 'menu.deviceNotTrusted',
  'User not found': 'menu.userNotFound',
  'Cross-origin request forbidden': 'api.errForbidden',
  'Internal server error': 'api.errInternal',
  'Request failed': 'api.requestFailed',
  'Invalid response from server': 'api.invalidResponse',
  'Network error, please retry': 'api.networkError',
}

/** 把后端 / 客户端 API 错误文案本地化；未知文案原样返回。 */
export function translateServerMessage(message: string): string {
  const key = SERVER_MESSAGE_KEYS[message]
  return key ? translateKey(key) : message
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(getSavedLang)

  const setLang = useCallback((next: Lang) => {
    setLangState(next)
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next)
    } catch {
      // ignore
    }
  }, [])

  const t = useCallback(
    (key: TKey): string => TRANSLATIONS[lang][key] ?? TRANSLATIONS.en[key] ?? key,
    [lang],
  )

  const locale = useMemo(() => LOCALES[lang], [lang])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const value = useMemo(
    () => ({ lang, setLang, t, locale }),
    [lang, setLang, t, locale],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext)
  if (!context) {
    throw new Error('useI18n must be used within I18nProvider')
  }
  return context
}
