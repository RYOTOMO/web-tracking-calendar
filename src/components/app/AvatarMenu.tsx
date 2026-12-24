import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ApiError,
  authSwitch,
  listUsers,
  type ApiUser,
} from '../../lib/api'
import { useI18n, type TKey } from '../../lib/i18n'

interface AvatarMenuProps {
  username: string
  avatar: string | null
  open: boolean
  onToggle: () => void
  onClose: () => void
  onSignOut: () => void
  /** 切换用户成功：通知上层更新会话用户与头像。 */
  onSwitched: (username: string, avatarUrl: string | null) => void
  /** 会话失效（401）：回到登录画面。 */
  onSessionExpired: () => void
  onManageTabs: () => void
  onOpenSettings: () => void
}

/** 当前登录用户的头像内容：有头像显示图片，否则显示默认白色 person 图标。 */
function AvatarContent({ avatar }: { avatar: string | null }) {
  if (avatar) {
    return (
      <img
        className="session-avatar-image"
        src={avatar}
        alt=""
        draggable={false}
      />
    )
  }

  return (
    <svg
      className="session-avatar-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="currentColor"
        d="M12 12.25a4.375 4.375 0 1 0 0-8.75 4.375 4.375 0 0 0 0 8.75Zm0 1.75c-4.42 0-8 2.42-8 5.4 0 .72.58 1.3 1.3 1.3h13.4c.72 0 1.3-.58 1.3-1.3 0-2.98-3.58-5.4-8-5.4Z"
      />
    </svg>
  )
}

export default function AvatarMenu({
  username,
  avatar,
  open,
  onToggle,
  onClose,
  onSignOut,
  onSwitched,
  onSessionExpired,
  onManageTabs,
  onOpenSettings,
}: AvatarMenuProps) {
  const { t } = useI18n()
  const dockRef = useRef<HTMLDivElement>(null)
  const switcherRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const switcherRequestRef = useRef(0)

  // 用户选择器浮层状态
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [users, setUsers] = useState<ApiUser[] | null>(null)
  const [usersLoading, setUsersLoading] = useState(false)
  const [switcherError, setSwitcherError] = useState<TKey | null>(null)
  const [pendingUsername, setPendingUsername] = useState<string | null>(null)

  // 外部关闭以 pointerdown 起点判断：只有按下发生在头像按钮与菜单之外才关闭；
  // 在菜单内按下、拖到外部松开（或后续 click 落到公共祖先）不会关闭菜单。
  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(event.target as Node)) {
        onClose()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [open, onClose])

  const closeSwitcher = useCallback(() => {
    switcherRequestRef.current += 1
    setSwitcherOpen(false)
    setUsers(null)
    setUsersLoading(false)
    setSwitcherError(null)
    setPendingUsername(null)
  }, [])

  // 打开选择器时拉取用户列表；过期请求通过递增序号丢弃。
  const openSwitcher = useCallback(() => {
    onClose()
    setSwitcherOpen(true)
    setUsers(null)
    setUsersLoading(true)
    setSwitcherError(null)
    setPendingUsername(null)

    const requestId = ++switcherRequestRef.current
    listUsers()
      .then((list) => {
        if (switcherRequestRef.current !== requestId) return
        setUsers(list)
      })
      .catch((error: unknown) => {
        if (switcherRequestRef.current !== requestId) return
        if (error instanceof ApiError && error.status === 401) {
          closeSwitcher()
          onSessionExpired()
          return
        }
        setSwitcherError('menu.failedLoadUsers')
      })
      .finally(() => {
        if (switcherRequestRef.current !== requestId) return
        setUsersLoading(false)
      })
  }, [closeSwitcher, onClose, onSessionExpired])

  // Esc 关闭用户选择器（优先于 AppView 的菜单/Esc 逻辑）；打开时聚焦关闭按钮。
  useEffect(() => {
    if (!switcherOpen) return
    closeButtonRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      closeSwitcher()
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () =>
      document.removeEventListener('keydown', handleKeyDown, true)
  }, [switcherOpen, closeSwitcher])

  useEffect(() => {
    return () => {
      switcherRequestRef.current += 1
    }
  }, [])

  const handleSelectUser = async (targetUsername: string) => {
    if (pendingUsername) return
    setPendingUsername(targetUsername)
    setSwitcherError(null)
    try {
      const user = await authSwitch(targetUsername)
      onSwitched(user.username, user.avatarUrl)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        closeSwitcher()
        onSessionExpired()
        return
      }
      if (error instanceof ApiError && error.status === 403) {
        setSwitcherError('menu.deviceNotTrusted')
        return
      }
      if (error instanceof ApiError && error.status === 404) {
        setSwitcherError('menu.userNotFound')
        return
      }
      setSwitcherError('menu.failedSwitch')
    } finally {
      setPendingUsername(null)
    }
  }

  return (
    <div className="avatar-dock" ref={dockRef}>
      <button
        type="button"
        className="avatar-trigger"
        onClick={onToggle}
        aria-label={t('menu.accountMenu')}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <AvatarContent avatar={avatar} />
      </button>

      {open && (
        <div
          className="avatar-menu"
          role="menu"
          aria-label={t('menu.accountMenu')}
        >
          <div className="avatar-menu-user">
            <span className="avatar-menu-avatar">
              <AvatarContent avatar={avatar} />
            </span>
            <span className="avatar-menu-username">{username}</span>
          </div>

          <button
            type="button"
            role="menuitem"
            className="avatar-menu-item"
            onClick={openSwitcher}
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M7 7h12m0 0-3-3m3 3-3 3M17 17H5m0 0 3-3m-3 3 3 3" />
            </svg>
            {t('menu.switchUser')}
          </button>

          <button
            type="button"
            role="menuitem"
            className="avatar-menu-item"
            onClick={onOpenSettings}
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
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
            {t('menu.settings')}
          </button>

          <button
            type="button"
            role="menuitem"
            className="avatar-menu-item"
            onClick={onManageTabs}
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M4 7h9M18 7h2M4 12h2M11 12h9M4 17h6M15 17h5" />
              <circle cx="15.5" cy="7" r="2.1" />
              <circle cx="8.5" cy="12" r="2.1" />
              <circle cx="12.5" cy="17" r="2.1" />
            </svg>
            {t('menu.manageTabs')}
          </button>

          <div className="avatar-menu-divider" role="separator" />

          <button
            type="button"
            role="menuitem"
            className="avatar-menu-item avatar-menu-item--danger"
            onClick={onSignOut}
          >
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M15 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3" />
              <path d="M10 8l4 4-4 4M14 12H4" />
            </svg>
            {t('menu.signOut')}
          </button>
        </div>
      )}

      {switcherOpen && createPortal(
        <div
          className="popover-backdrop"
          onPointerDown={(event) => {
            // 仅当按下起点位于用户选择器面板之外（backdrop 本身）时才关闭；
            // 面板内（包括列表项）按下后拖到外部松开不会关闭。
            if (!switcherRef.current?.contains(event.target as Node)) {
              closeSwitcher()
            }
          }}
        >
          <div
            ref={switcherRef}
            className="user-switcher"
            role="dialog"
            aria-modal="true"
            aria-label={t('menu.switchUser')}
          >
            <div className="user-switcher-header">
              <span className="user-switcher-title">
                {t('menu.switchUser')}
              </span>
              <button
                ref={closeButtonRef}
                type="button"
                className="user-switcher-close"
                aria-label={t('common.close')}
                onClick={closeSwitcher}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            <div className="user-switcher-body">
              {usersLoading ? (
                <p className="user-switcher-status" role="status">
                  {t('common.loading')}
                </p>
              ) : (
                <>
                  {switcherError && (
                    <p className="user-switcher-error" role="alert">
                      {t(switcherError)}
                    </p>
                  )}
                  {users && users.length === 0 && !switcherError && (
                    <p className="user-switcher-status">
                      {t('menu.noUsers')}
                    </p>
                  )}
                  {users && users.length > 0 && (
                    <ul className="user-switcher-list">
                      {users.map((user) => {
                        const isPending = pendingUsername === user.username
                        return (
                          <li key={user.username}>
                            <button
                              type="button"
                              className="user-switcher-item"
                              disabled={pendingUsername !== null}
                              onClick={() => handleSelectUser(user.username)}
                            >
                              <span className="avatar-menu-avatar">
                                <AvatarContent avatar={user.avatarUrl} />
                              </span>
                              <span className="user-switcher-name">
                                {user.username}
                              </span>
                              {isPending && (
                                <span
                                  className="user-switcher-pending"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
