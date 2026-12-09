export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export const conflict = () =>
  new AppError(
    409,
    "其他同事已修改此记录。本次输入已保留，请重新加载最新版本后核对并重试。",
  );
