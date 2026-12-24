import { useCallback, useEffect, useState } from 'react'
import AuthView from './components/auth/AuthView'
import AppView from './components/app/AppView'
import { authLogout, authMe } from './lib/api'
import { useI18n } from './lib/i18n'

type View = 'login' | 'register' | 'app'

export default function App() {
  const { t } = useI18n()
  // 顶层状态机：挂载时向真实后端查询当前会话；登录/注册画面由 AuthView 负责双 pane。
  const [booting, setBooting] = useState(true)
  const [sessionUser, setSessionUser] = useState<string | null>(null)
  const [sessionAvatar, setSessionAvatar] = useState<string | null>(null)
  const [view, setView] = useState<View>('login')

  useEffect(() => {
    let cancelled = false

    authMe()
      .then((user) => {
        if (cancelled) return
        setSessionUser(user.username)
        setSessionAvatar(user.avatarUrl)
        setView('app')
      })
      .catch(() => {
        // 401（未登录）或网络异常：回到登录画面。
        if (cancelled) return
        setSessionUser(null)
        setSessionAvatar(null)
        setView('login')
      })
      .finally(() => {
        if (!cancelled) setBooting(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const handleSignedIn = useCallback(
    (username: string, avatarUrl: string | null) => {
      setSessionUser(username)
      setSessionAvatar(avatarUrl)
      setView('app')
    },
    [],
  )

  const handleSignOut = useCallback(() => {
    // 即使后端登出失败（如会话已过期）也照常回到登录画面。
    void authLogout()
      .catch(() => undefined)
      .finally(() => {
        setSessionUser(null)
        setSessionAvatar(null)
        setView('login')
      })
  }, [])

  const handleAuthModeChange = useCallback((mode: 'login' | 'register') => {
    setView(mode)
  }, [])

  if (booting) {
    return (
      <main className="page auth-loading-page">
        <div className="auth-loading" role="status" aria-label={t('common.loading')}>
          <span className="auth-spinner" aria-hidden="true" />
        </div>
      </main>
    )
  }

  if (view === 'app' && sessionUser) {
    return (
      <AppView
        key={sessionUser}
        username={sessionUser}
        avatarUrl={sessionAvatar}
        onSignOut={handleSignOut}
        onSignedIn={handleSignedIn}
      />
    )
  }

  return (
    <AuthView
      onSignedIn={handleSignedIn}
      onModeChange={handleAuthModeChange}
    />
  )
}
