export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    ...options,
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      ...(options.body && !(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
  });
  const value = await res.json();
  if (!res.ok) {
    if (res.status === 401) window.location.replace("/login");
    else if (res.status === 403 && value.error?.includes("初始密码"))
      window.location.replace("/account/password");
    throw new ApiError(res.status, value.error || "请求失败");
  }
  return value as T;
}
export const dateTime = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString("zh-CN", {
        timeZone: "Asia/Shanghai",
        hour12: false,
      })
    : "—";
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "操作失败，请重试";
