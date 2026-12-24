/** 只记路由模板或后台操作名、系统错误码。异常消息和调用栈可能带有正文、账号或磁盘路径。 */
export function report(operation: string, error: unknown): void {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
  console.error(operation, typeof code === 'string' && /^(E[A-Z0-9]+|SQLITE_[A-Z0-9_]+)$/.test(code) ? code : 'unknown')
}
