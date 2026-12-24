import { useRef, type ChangeEvent } from 'react'
import { useI18n } from '../lib/i18n'

/** 头像大小上限：1.5MB，与后端限制一致。 */
const MAX_AVATAR_BYTES = 1.5 * 1024 * 1024

interface AvatarGraphicProps {
  avatar: string | null
  alt: string
}

/** 头像圆形内的视觉内容：有图显示图片，无图显示默认白色 person 图标。 */
function AvatarGraphic({ avatar, alt }: AvatarGraphicProps) {
  if (avatar) {
    return <img className="avatar-image" src={avatar} alt={alt} draggable={false} />
  }

  return (
    <svg
      className="avatar-icon"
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

/**
 * 头像纯展示组件（登录页使用）。
 * 登录页头像仅作识别显示，上传入口只在注册页。
 * 因此这里只用 <div> 渲染：不是按钮、无点击行为、无 file input、
 * 无悬停遮罩、无 "Upload avatar" 文案、cursor 不为 pointer、不参与键盘聚焦。
 */
export function AvatarDisplay({ avatar }: { avatar: string | null }) {
  const { t } = useI18n()
  return (
    <div className="avatar-wrap">
      <div className="avatar-display">
        <AvatarGraphic avatar={avatar} alt={t('auth.userAvatar')} />
      </div>
    </div>
  )
}

interface AvatarUploaderProps {
  /** 当前头像 dataURL；为 null 时显示默认蓝色头像。 */
  avatar: string | null
  onAvatarChange: (dataUrl: string) => void
  /** 选中的原始 File（用于注册时 FormData 上传）；未选择时为 null。 */
  onAvatarFile: (file: File | null) => void
  onError: (message: string) => void
}

/**
 * 可上传头像组件（注册页使用，是用户设置头像的唯一入口）：
 * - 默认：蓝色圆底 + 内联白色 person 图标；
 * - 已上传：dataURL 图片铺满圆形，object-fit: cover 居中裁切；
 * - 点击圆形或按 Enter / 空格可重新选择本地图片，悬停显示 "Upload avatar" 遮罩。
 */
export function AvatarUploader({
  avatar,
  onAvatarChange,
  onAvatarFile,
  onError,
}: AvatarUploaderProps) {
  const { t } = useI18n()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const openFilePicker = () => {
    fileInputRef.current?.click()
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // 立即清空 value，保证连续选择同一张图片也能再次触发 change。
    event.target.value = ''
    if (!file) return

    if (!file.type.startsWith('image/')) {
      onError(t('auth.noticeImagesOnly'))
      return
    }

    if (file.size > MAX_AVATAR_BYTES) {
      onError(t('auth.noticeImageTooBig'))
      return
    }

    // 预览仍使用 dataURL；原始 File 同时交给上层，注册时通过 FormData 上传后端。
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onAvatarChange(reader.result)
        onAvatarFile(file)
      } else {
        onError(t('auth.noticeReadFailed'))
      }
    }
    reader.onerror = () => onError(t('auth.noticeReadFailed'))
    reader.readAsDataURL(file)
  }

  return (
    <div className="avatar-wrap">
      <button
        className="avatar-button"
        type="button"
        onClick={openFilePicker}
        aria-label={t('auth.uploadAvatar')}
      >
        <AvatarGraphic avatar={avatar} alt={t('auth.avatarPreview')} />
        <span className="avatar-overlay" aria-hidden="true">
          {t('auth.uploadAvatar')}
        </span>
      </button>

      <input
        ref={fileInputRef}
        className="avatar-input"
        type="file"
        accept="image/*"
        hidden
        onChange={handleFileChange}
      />
    </div>
  )
}
