import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { AvatarDisplay, AvatarUploader } from '../AvatarUploader'
import { useI18n } from '../../lib/i18n'
import {
  ApiError,
  authLogin,
  authRegister,
  getApiErrorMessage,
  getUser,
} from '../../lib/api'

type Mode = 'login' | 'register'
type NoticeTone = 'success' | 'error'

interface Notice {
  tone: NoticeTone
  text: string
}

interface LoginFieldErrors {
  username?: string
  password?: string
}

interface RegisterFieldErrors {
  username?: string
  password?: string
  confirmPassword?: string
}

interface AuthViewProps {
  /** 登录 / 注册成功时通知顶层状态机切换到主应用。 */
  onSignedIn: (username: string, avatarUrl: string | null) => void
  /** 登录 / 注册画面切换时通知顶层（可选）。 */
  onModeChange?: (mode: Mode) => void
}

/** 抖音音符 path（simple-icons 的 TikTok/Douyin 同一标识）：底层青色、上层黑色各渲染一次。 */
const DOUYIN_ICON_PATH =
  'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z'

export default function AuthView({ onSignedIn, onModeChange }: AuthViewProps) {
  const { t } = useI18n()
  const [mode, setMode] = useState<Mode>('login')

  // 登录表单
  const [loginUsername, setLoginUsername] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginErrors, setLoginErrors] = useState<LoginFieldErrors>({})
  const [loginNotice, setLoginNotice] = useState<Notice | null>(null)
  const [loginSubmitting, setLoginSubmitting] = useState(false)
  const [loginAvatar, setLoginAvatar] = useState<string | null>(null)
  const loginNoticeTimer = useRef<number | null>(null)
  const avatarRequestSeq = useRef(0)

  // 注册表单
  const [registerUsername, setRegisterUsername] = useState('')
  const [registerPassword, setRegisterPassword] = useState('')
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState('')
  const [registerErrors, setRegisterErrors] = useState<RegisterFieldErrors>({})
  const [registerAvatar, setRegisterAvatar] = useState<string | null>(null)
  const [registerAvatarFile, setRegisterAvatarFile] = useState<File | null>(null)
  const [registerNotice, setRegisterNotice] = useState<Notice | null>(null)
  const [registerSubmitting, setRegisterSubmitting] = useState(false)

  useEffect(() => {
    document.title = `Web Tracking · ${mode === 'login' ? t('auth.signIn') : t('auth.createAccount')}`
  }, [mode, t])

  const clearLoginNoticeTimer = useCallback(() => {
    if (loginNoticeTimer.current !== null) {
      window.clearTimeout(loginNoticeTimer.current)
      loginNoticeTimer.current = null
    }
  }, [])

  useEffect(() => {
    return () => clearLoginNoticeTimer()
  }, [clearLoginNoticeTimer])

  const showLoginNotice = useCallback(
    (notice: Notice | null, autoHideMs?: number) => {
      clearLoginNoticeTimer()
      setLoginNotice(notice)

      if (notice && autoHideMs) {
        loginNoticeTimer.current = window.setTimeout(() => {
          loginNoticeTimer.current = null
          setLoginNotice(null)
        }, autoHideMs)
      }
    },
    [clearLoginNoticeTimer],
  )

  /**
   * 登录头像联动：username 变化后防抖 250ms 调 GET /api/users/{name}。
   * 成功且 avatarUrl 非空时显示该头像；404 / 空值 / 失败均回到默认蓝色头像。
   * 用递增序号丢弃过期响应，避免慢请求覆盖最新输入。
   * 登录页头像仅作识别显示，上传入口只在注册页。
   */
  useEffect(() => {
    const trimmed = loginUsername.trim()
    const requestId = ++avatarRequestSeq.current
    setLoginAvatar(null)

    if (!trimmed) return

    const timer = window.setTimeout(() => {
      getUser(trimmed)
        .then((user) => {
          if (avatarRequestSeq.current !== requestId) return
          setLoginAvatar(user.avatarUrl)
        })
        .catch(() => {
          if (avatarRequestSeq.current !== requestId) return
          setLoginAvatar(null)
        })
    }, 250)

    return () => window.clearTimeout(timer)
  }, [loginUsername])

  const switchMode = (nextMode: Mode) => {
    if (nextMode === mode) return

    clearLoginNoticeTimer()
    setLoginNotice(null)
    setLoginErrors({})
    setRegisterNotice(null)
    setRegisterErrors({})
    setMode(nextMode)
    onModeChange?.(nextMode)
  }

  // ---------- 登录 ----------

  const handleLoginUsernameChange = (value: string) => {
    setLoginUsername(value)
    // 重新输入用户名后，只读头像自动跟随匹配到的账号（或回到默认头像）。
    if (loginErrors.username) {
      setLoginErrors((prev) => ({ ...prev, username: undefined }))
    }
    if (loginNotice) showLoginNotice(null)
  }

  const handleLoginPasswordChange = (value: string) => {
    setLoginPassword(value)
    if (loginErrors.password) {
      setLoginErrors((prev) => ({ ...prev, password: undefined }))
    }
    if (loginNotice) showLoginNotice(null)
  }

  const handleLoginSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (loginSubmitting) return

    const username = loginUsername.trim()
    const nextErrors: LoginFieldErrors = {}
    if (!username) nextErrors.username = t('auth.errUsernameRequired')
    if (!loginPassword) nextErrors.password = t('auth.errPasswordRequired')

    setLoginErrors(nextErrors)
    if (nextErrors.username || nextErrors.password) {
      showLoginNotice(null)
      return
    }

    setLoginSubmitting(true)
    showLoginNotice(null)
    try {
      const user = await authLogin(username, loginPassword)
      // 登录成功：通知顶层状态机进入主应用（Cookie 会话已由后端下发）。
      onSignedIn(user.username, user.avatarUrl)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        showLoginNotice({ tone: 'error', text: t('auth.noticeIncorrect') })
      } else if (error instanceof ApiError && error.status === 429) {
        showLoginNotice({ tone: 'error', text: t('auth.noticeTooMany') })
      } else {
        showLoginNotice({
          tone: 'error',
          text: getApiErrorMessage(error, t('auth.noticeSignInFailed')),
        })
      }
    } finally {
      setLoginSubmitting(false)
    }
  }

  // ---------- 注册 ----------

  const handleRegisterUsernameChange = (value: string) => {
    setRegisterUsername(value)
    if (registerErrors.username) {
      setRegisterErrors((prev) => ({ ...prev, username: undefined }))
    }
    if (registerNotice) setRegisterNotice(null)
  }

  const handleRegisterPasswordChange = (value: string) => {
    setRegisterPassword(value)
    // 修改密码后，旧的密码错误与“两次密码不一致”提示都不再可靠，一并清除。
    if (registerErrors.password || registerErrors.confirmPassword) {
      setRegisterErrors((prev) => ({
        ...prev,
        password: undefined,
        confirmPassword: undefined,
      }))
    }
    if (registerNotice) setRegisterNotice(null)
  }

  const handleRegisterConfirmPasswordChange = (value: string) => {
    setRegisterConfirmPassword(value)
    if (registerErrors.confirmPassword) {
      setRegisterErrors((prev) => ({ ...prev, confirmPassword: undefined }))
    }
    if (registerNotice) setRegisterNotice(null)
  }

  const handleRegisterAvatarChange = (dataUrl: string) => {
    setRegisterAvatar(dataUrl)
    setRegisterNotice(null)
  }

  const handleRegisterAvatarFile = (file: File | null) => {
    setRegisterAvatarFile(file)
    setRegisterNotice(null)
  }

  const handleRegisterAvatarError = (message: string) => {
    setRegisterNotice({ tone: 'error', text: message })
  }

  const handleRegisterSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (registerSubmitting) return

    const username = registerUsername.trim()
    const nextErrors: RegisterFieldErrors = {}

    if (!username) {
      nextErrors.username = t('auth.errUsernameRequired')
    }

    if (!registerPassword.trim()) {
      nextErrors.password = t('auth.errPasswordRequired')
    }

    if (!registerConfirmPassword) {
      nextErrors.confirmPassword = t('auth.errConfirmPassword')
    } else if (registerPassword && registerPassword !== registerConfirmPassword) {
      nextErrors.confirmPassword = t('auth.errPasswordsMismatch')
    }

    setRegisterErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      setRegisterNotice(null)
      return
    }

    const formData = new FormData()
    formData.append('username', username)
    formData.append('password', registerPassword)
    if (registerAvatarFile) {
      formData.append('avatar', registerAvatarFile)
    }

    setRegisterSubmitting(true)
    setRegisterNotice(null)
    try {
      // 注册即登录：后端同时建立会话与受信设备 Cookie，成功后直接进入主应用。
      const user = await authRegister(formData)
      onSignedIn(user.username, user.avatarUrl)
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setRegisterErrors({ username: t('auth.errUsernameExists') })
      } else if (error instanceof ApiError && error.status === 413) {
        setRegisterNotice({
          tone: 'error',
          text: t('auth.noticeImageTooBig'),
        })
      } else {
        setRegisterNotice({
          tone: 'error',
          text: getApiErrorMessage(error, t('auth.noticeSignUpFailed')),
        })
      }
    } finally {
      setRegisterSubmitting(false)
    }
  }

  return (
    <main className="page">
      <section className="auth-card" aria-label={t('menu.account')}>
        <div className="auth-panes">
          {/* 登录画面 */}
          <div
            className={`pane pane--login${mode === 'login' ? ' is-active' : ''}`}
            aria-hidden={mode !== 'login'}
            inert={mode !== 'login'}
          >
            <form className="auth-form" onSubmit={handleLoginSubmit} noValidate>
              {/* 登录页头像仅作识别显示，上传入口只在注册页。 */}
              <AvatarDisplay avatar={loginAvatar} />

              <div className="fields">
                <div className="field">
                  <label className="field-label" htmlFor="login-username">{t('auth.username')}</label>
                  <input
                    id="login-username"
                    className={`text-input${loginErrors.username ? ' has-error' : ''}`}
                    type="text"
                    name="username"
                    value={loginUsername}
                    onChange={(event) => handleLoginUsernameChange(event.target.value)}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={loginErrors.username ? true : undefined}
                    aria-describedby="login-username-error"
                  />
                  <p className="field-error" id="login-username-error">
                    {loginErrors.username || ''}
                  </p>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="login-password">{t('auth.password')}</label>
                  <input
                    id="login-password"
                    className={`text-input${loginErrors.password ? ' has-error' : ''}`}
                    type="password"
                    name="password"
                    value={loginPassword}
                    onChange={(event) => handleLoginPasswordChange(event.target.value)}
                    autoComplete="current-password"
                    aria-invalid={loginErrors.password ? true : undefined}
                    aria-describedby="login-password-error"
                  />
                  <p className="field-error" id="login-password-error">
                    {loginErrors.password || ''}
                  </p>
                </div>
              </div>

              <div className="submit-row">
                <button
                  className="submit-button"
                  type="submit"
                  disabled={loginSubmitting}
                >
                  {t('auth.signIn')}
                </button>
                {/* TODO: 接入用户管理（增删用户）功能；当前按钮仅为入口占位，暂无功能。 */}
                <button
                  className="gear-button"
                  type="button"
                  aria-label={t('menu.userManagement')}
                >
                  <svg
                    className="gear-icon"
                    viewBox="0 0 24 24"
                    width="20"
                    height="20"
                    fill="currentColor"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path
                      fillRule="evenodd"
                      clipRule="evenodd"
                      d="M11.078 2.25c-.917 0-1.699.663-1.85 1.567L9.05 4.889c-.02.12-.115.26-.297.348a7.493 7.493 0 0 0-.986.57c-.166.115-.334.126-.45.083L6.3 5.508a1.875 1.875 0 0 0-2.282.819l-.922 1.597a1.875 1.875 0 0 0 .432 2.385l.84.692c.095.078.17.229.154.43a7.598 7.598 0 0 0 0 1.139c.015.2-.059.352-.153.43l-.841.692a1.875 1.875 0 0 0-.432 2.385l.922 1.597a1.875 1.875 0 0 0 2.282.818l1.019-.382c.115-.043.283-.031.45.082.312.214.641.405.985.57.182.088.277.228.297.35l.178 1.071c.151.904.933 1.567 1.85 1.567h1.844c.916 0 1.699-.663 1.85-1.567l.178-1.072c.02-.12.114-.26.297-.349.344-.165.673-.356.985-.57.167-.114.335-.125.45-.082l1.02.382a1.875 1.875 0 0 0 2.28-.819l.923-1.597a1.875 1.875 0 0 0-.432-2.385l-.84-.692c-.095-.078-.17-.229-.154-.43a7.614 7.614 0 0 0 0-1.139c-.016-.2.059-.352.153-.43l.84-.692c.708-.582.891-1.59.433-2.385l-.922-1.597a1.875 1.875 0 0 0-2.282-.818l-1.02.382c-.114.043-.282.031-.449-.083a7.49 7.49 0 0 0-.985-.57c-.183-.087-.277-.227-.297-.348l-.179-1.072a1.875 1.875 0 0 0-1.85-1.567h-1.843ZM12 15.75a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5Z"
                    />
                  </svg>
                </button>
              </div>

              <p
                key={loginNotice ? `${loginNotice.tone}-${loginNotice.text}` : 'empty'}
                className={`notice${loginNotice ? ` notice--${loginNotice.tone}` : ''}`}
                role="status"
                aria-live="polite"
              >
                {loginNotice?.text ?? ''}
              </p>

              <div className="pane-footer">
                <div className="footer-meta">
                  <p className="footer-tagline">{`– ${t('auth.quickJump')} –`}</p>
                  <div className="footer-icons">
                    {/* GitHub 仓库主页 */}
                    <a
                      className="footer-icon-link"
                      href="https://github.com/RYOTOMO/web-tracking-calendar"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="GitHub"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="#181717"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
                      </svg>
                    </a>

                    {/* TODO: 替换为真实链接（Bilibili 占位地址） */}
                    <a
                      className="footer-icon-link"
                      href="https://www.bilibili.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Bilibili"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="#00A1D6"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path d="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.756 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373Z" />
                      </svg>
                    </a>

                    {/* TODO: 替换为真实链接（抖音占位地址） */}
                    <a
                      className="footer-icon-link"
                      href="https://www.douyin.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Douyin"
                    >
                      <span className="douyin-icon" aria-hidden="true">
                        <svg
                          className="douyin-layer douyin-layer--back"
                          viewBox="0 0 24 24"
                          width="20"
                          height="20"
                          fill="#25F4EE"
                          aria-hidden="true"
                          focusable="false"
                        >
                          <path d={DOUYIN_ICON_PATH} />
                        </svg>
                        <svg
                          className="douyin-layer douyin-layer--front"
                          viewBox="0 0 24 24"
                          width="20"
                          height="20"
                          fill="#000000"
                          aria-hidden="true"
                          focusable="false"
                        >
                          <path d={DOUYIN_ICON_PATH} />
                        </svg>
                      </span>
                    </a>

                    {/* GitHub 仓库 README */}
                    <a
                      className="readme-badge"
                      href="https://github.com/RYOTOMO/web-tracking-calendar#readme"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t('auth.viewReadme')}
                    >
                      R
                    </a>
                  </div>
                </div>
                <button
                  className="switch-link"
                  type="button"
                  onClick={() => switchMode('register')}
                >
                  {t('auth.createAccount')}
                </button>
              </div>
            </form>
          </div>

          {/* 注册画面 */}
          <div
            className={`pane pane--register${mode === 'register' ? ' is-active' : ''}`}
            aria-hidden={mode !== 'register'}
            inert={mode !== 'register'}
          >
            <form className="auth-form" onSubmit={handleRegisterSubmit} noValidate>
              <AvatarUploader
                avatar={registerAvatar}
                onAvatarChange={handleRegisterAvatarChange}
                onAvatarFile={handleRegisterAvatarFile}
                onError={handleRegisterAvatarError}
              />

              <div className="fields">
                <div className="field">
                  <label className="field-label" htmlFor="register-username">{t('auth.username')}</label>
                  <input
                    id="register-username"
                    className={`text-input${registerErrors.username ? ' has-error' : ''}`}
                    type="text"
                    name="username"
                    value={registerUsername}
                    onChange={(event) => handleRegisterUsernameChange(event.target.value)}
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={registerErrors.username ? true : undefined}
                    aria-describedby="register-username-error"
                  />
                  <p className="field-error" id="register-username-error">
                    {registerErrors.username || ''}
                  </p>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="register-password">{t('auth.password')}</label>
                  <input
                    id="register-password"
                    className={`text-input${registerErrors.password ? ' has-error' : ''}`}
                    type="password"
                    name="new-password"
                    value={registerPassword}
                    onChange={(event) => handleRegisterPasswordChange(event.target.value)}
                    autoComplete="new-password"
                    aria-invalid={registerErrors.password ? true : undefined}
                    aria-describedby="register-password-error"
                  />
                  <p className="field-error" id="register-password-error">
                    {registerErrors.password || ''}
                  </p>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="register-confirm-password">{t('auth.confirmPassword')}</label>
                  <input
                    id="register-confirm-password"
                    className={`text-input${registerErrors.confirmPassword ? ' has-error' : ''}`}
                    type="password"
                    name="confirm-password"
                    value={registerConfirmPassword}
                    onChange={(event) =>
                      handleRegisterConfirmPasswordChange(event.target.value)
                    }
                    autoComplete="new-password"
                    aria-invalid={registerErrors.confirmPassword ? true : undefined}
                    aria-describedby="register-confirm-password-error"
                  />
                  <p className="field-error" id="register-confirm-password-error">
                    {registerErrors.confirmPassword || ''}
                  </p>
                </div>
              </div>

              <button
                className="submit-button"
                type="submit"
                disabled={registerSubmitting}
              >
                {t('auth.createAccount')}
              </button>

              <p
                key={registerNotice ? `${registerNotice.tone}-${registerNotice.text}` : 'empty'}
                className={`notice${registerNotice ? ` notice--${registerNotice.tone}` : ''}`}
                role="status"
                aria-live="polite"
              >
                {registerNotice?.text ?? ''}
              </p>

              <div className="pane-footer">
                <button
                  className="switch-link"
                  type="button"
                  onClick={() => switchMode('login')}
                >
                  {t('auth.signIn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>
    </main>
  )
}
