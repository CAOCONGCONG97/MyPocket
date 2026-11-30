/** 存储已经换过时，只通知还开着的窗口自己重新读取。事件不携带内容。 */
export function notifyIfWindowOpen(isOpen: boolean, send: () => void): boolean {
  if (!isOpen) {
    return false
  }
  send()
  return true
}
