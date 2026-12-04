/**
 * 哈讯登录在密码库里是一条普通登录条目，不是新的条目类型。
 * 网站名给用户看，说明里的标记用来认回同一条，避免和手添的同名条目混在一起。
 */
export const HAXUN_VAULT_SITE_NAME = '哈讯 VPN'
export const HAXUN_VAULT_NOTE = 'mypocket:haxun-vpn'

export type HaxunVaultRecord = {
  id: string
  account: string
  password: string
}

export type HaxunVaultRead =
  | { ok: true; record: HaxunVaultRecord }
  | { ok: false; locked: boolean }

export type HaxunVaultPort = {
  read(entryId: string): HaxunVaultRead
  save(entryId: string, account: string, password: string | null): { id: string; account: string }
  forget(entryId: string): void
}

type HaxunVaultCandidate = {
  id: string
  note: string
  account: string
  password: string
}

/** 优先用设置里记下的条目 id，否则认说明标记。 */
export function findHaxunVaultEntry<T extends HaxunVaultCandidate>(
  entries: readonly T[],
  entryId: string
): T | undefined {
  const wantedId = entryId.trim()
  if (wantedId) {
    const byId = entries.find((entry) => entry.id === wantedId)
    if (byId) {
      return byId
    }
  }
  return entries.find((entry) => entry.note.trim() === HAXUN_VAULT_NOTE)
}
