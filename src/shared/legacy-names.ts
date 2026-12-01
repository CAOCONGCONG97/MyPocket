/**
 * 只给升级迁移用。新代码不要再引用这些旧标识。
 * 旧安装的 npm 名是 remind，用户数据在 %APPDATA%\remind；
 * 若某次打包用产品名做目录，数据会在 %APPDATA%\私人口袋。
 */
export const LEGACY_USER_DATA_DIR_NAMES = ['remind', '私人口袋']

export const LEGACY_APP_ID = 'com.chaopin.remind'
export const LEGACY_AUMID = 'com.chaopin.remind'

/** 旧开机启动项的值名。当前项名是「私人口袋」，这些只在启动时删掉，避免留下两个自启。 */
export const LEGACY_RUN_VALUES = [
  'electron.app.Electron',
  'electron.app.remind',
  '强制休息提醒',
  'RemindForcedRest',
  'remind',
  'MyPocket'
]

export const LEGACY_VAULT_APP = 'remind-vault'
export const LEGACY_CLOUD_APP = 'remind-pocket-cloud'
export const LEGACY_BUNDLE_APP = 'remind-pocket'
export const LEGACY_AUTHENTICATOR_APP = 'remind-authenticator'
