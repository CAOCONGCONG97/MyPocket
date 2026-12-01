export type DefaultAccount = { id: string; isDefault?: boolean }

/** 只保留一个默认。指定的账号标上，其余清掉。 */
export function withSingleDefault<T extends DefaultAccount>(accounts: T[], id: string): T[] {
  if (!accounts.some((account) => account.id === id)) {
    throw new Error('账号不存在')
  }
  return accounts.map((account) => ({ ...account, isDefault: account.id === id }))
}

/** 有默认用默认；没默认且只有一个就用它；多个且没有默认时返回 null，让托盘出子菜单。 */
export function resolveCopyAccount<T extends DefaultAccount>(accounts: T[], requestedId?: string): T | null {
  if (requestedId) {
    return accounts.find((account) => account.id === requestedId) ?? null
  }
  const marked = accounts.find((account) => account.isDefault === true)
  if (marked) {
    return marked
  }
  if (accounts.length === 1) {
    return accounts[0] ?? null
  }
  return null
}
