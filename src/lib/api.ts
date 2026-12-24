/**
 * 后端 API 轻量封装层。
 *
 * 鉴权完全依赖同源 HttpOnly Cookie 会话，浏览器会自动携带 Cookie，
 * 前端不再读写 localStorage 中的任何会话 / 用户数据。
 *
 * TODO(tracker)：后续打卡数据接口也统一走这里的 apiFetch：
 *   - GET/POST /api/trackers
 *   - PATCH/DELETE /api/trackers/:id
 *   - PUT /api/trackers/:id/records
 * 届时 trackerStore 的 localStorage 实现整体替换为 API 调用。
 */

import { translateServerMessage } from './i18n'

/** 后端返回的用户公开信息；avatarUrl 为同源绝对路径（如 /api/avatars/1.png），无头像时为 null。 */
export interface ApiUser {
  username: string
  avatarUrl: string | null
}

/** 携带 HTTP 状态码与后端 error 文案的 API 错误。 */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  /** 普通对象会自动 JSON 序列化；FormData / 字符串等原样传递。 */
  body?: BodyInit | Record<string, unknown> | null
}

function isPlainJsonBody(
  body: ApiFetchOptions['body'],
): body is Record<string, unknown> {
  return (
    body !== null &&
    body !== undefined &&
    typeof body === 'object' &&
    !(body instanceof FormData) &&
    !(body instanceof Blob) &&
    !(body instanceof URLSearchParams) &&
    !(body instanceof ArrayBuffer)
  )
}

/**
 * 统一请求封装：
 * - 默认 credentials: 'same-origin'，同源请求自动携带会话 / 设备 Cookie；
 * - 对象 body 自动序列化为 JSON 并设置 Content-Type；FormData 交给浏览器设置 multipart boundary；
 * - 非 2xx 响应读取后端 { error } 字段并抛出 ApiError（含 status）。
 */
export async function apiFetch(
  path: string,
  options: ApiFetchOptions = {},
): Promise<Response> {
  const { body, headers: rawHeaders, ...rest } = options
  const headers = new Headers(rawHeaders)

  let requestBody: BodyInit | undefined
  if (isPlainJsonBody(body)) {
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    requestBody = JSON.stringify(body)
  } else if (body !== null && body !== undefined) {
    requestBody = body as BodyInit
  }

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      ...rest,
      headers,
      body: requestBody,
    })
  } catch {
    throw new ApiError(0, 'Network error, please retry')
  }

  if (!response.ok) {
    let message = response.statusText || 'Request failed'
    try {
      const payload: unknown = await response.json()
      if (
        typeof payload === 'object' &&
        payload !== null &&
        typeof (payload as { error?: unknown }).error === 'string' &&
        (payload as { error: string }).error.length > 0
      ) {
        message = (payload as { error: string }).error
      }
    } catch {
      // 响应体不是 JSON（如 nginx 错误页）时沿用 statusText。
    }
    throw new ApiError(response.status, message)
  }

  return response
}

/** 解析 2xx JSON 响应体。 */
async function parseJson<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T
  } catch {
    throw new ApiError(response.status, 'Invalid response from server')
  }
}

/**
 * 读取错误文案：ApiError 使用后端信息（映射为当前语言），其余异常降级为调用方传入的本地化提示。
 */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) {
    return translateServerMessage(error.message)
  }
  return fallback
}

// ---------- 鉴权 ----------

/** POST /api/auth/register：multipart/form-data（username、password、可选 avatar）；注册即登录。 */
export async function authRegister(formData: FormData): Promise<ApiUser> {
  const response = await apiFetch('/api/auth/register', {
    method: 'POST',
    body: formData,
  })
  return parseJson<ApiUser>(response)
}

/** POST /api/auth/login：JSON { username, password }；成功后下发会话与设备 Cookie。 */
export async function authLogin(
  username: string,
  password: string,
): Promise<ApiUser> {
  const response = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { username, password },
  })
  return parseJson<ApiUser>(response)
}

/** POST /api/auth/logout：204；无论后端结果如何由调用方决定本地状态。 */
export async function authLogout(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' })
}

/** GET /api/auth/me：当前会话用户；未登录时抛出 status=401 的 ApiError。 */
export async function authMe(): Promise<ApiUser> {
  const response = await apiFetch('/api/auth/me', { method: 'GET' })
  return parseJson<ApiUser>(response)
}

/** POST /api/auth/switch：受信设备免密切换当前用户；403 表示设备未受信。 */
export async function authSwitch(username: string): Promise<ApiUser> {
  const response = await apiFetch('/api/auth/switch', {
    method: 'POST',
    body: { username },
  })
  return parseJson<ApiUser>(response)
}

// ---------- 用户公开资料 ----------

/** GET /api/users：按注册顺序返回全部用户公开信息。 */
export async function listUsers(): Promise<ApiUser[]> {
  const response = await apiFetch('/api/users', { method: 'GET' })
  return parseJson<ApiUser[]>(response)
}

/** GET /api/users/{name}：按用户名查询公开资料（登录页头像联动）；404 表示不存在。 */
export async function getUser(name: string): Promise<ApiUser> {
  const response = await apiFetch(`/api/users/${encodeURIComponent(name)}`, {
    method: 'GET',
  })
  return parseJson<ApiUser>(response)
}
