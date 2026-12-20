/**
 * MoLink language policy for the i18next detector.
 *
 * Upstream detects from `["localStorage", "navigator"]`. On Windows, Electron's
 * `navigator.languages` is the OS preferred-language list, e.g.
 * `zh-Hans-CN, en-US, ja, zh-TW`. i18next first looks for an exact supported
 * code across the WHOLE list, so plain `ja` wins over `zh-Hans-CN` (which only
 * matches `zh-Hans` in a later, script-level pass that never runs). Result:
 * Chinese Windows with a Japanese IME installed opens in Japanese, and the
 * detector caches it.
 *
 * MoLink policy: a language the user picked (cached in localStorage) wins;
 * otherwise the app opens in Simplified Chinese. The OS list is not consulted.
 */
import { COMPANY_NAME, DEFAULT_UI_LANGUAGE, PRODUCT_NAME } from './brand.ts'

/** Brand the bundled UI before interpolation. Never rewrite user, source or model text. */
export function workbenchMessages(messages: Record<string, string>): Record<string, string> {
  const result = { ...messages }
  for (const [key, value] of Object.entries(messages)) {
    if (!value.includes('Craft')) continue
    const product = value.replaceAll('Craft Agents Backend', COMPANY_NAME).replace(/Craft Agents?/g, PRODUCT_NAME)
    // Bare Craft also names an actual third-party workspace in source suggestions.
    result[key] = key === 'menu.craftMenu' || key.startsWith('onboarding.reauth.')
      ? product.replace(/\bCraft\b/g, COMPANY_NAME)
      : product
  }
  return result
}

/** Maps any Chinese tag to the registry's Simplified/Traditional code. */
export function normalizeChineseTag(tag: string): string {
  if (/^zh([-_](hans|cn|sg|my))?([-_]|$)/i.test(tag) && !/^zh[-_](hant|tw|hk|mo)/i.test(tag)) return 'zh-Hans'
  return tag
}

/** Detection options replacing upstream's `["localStorage", "navigator"]`. */
/** Only a language the user picked (cached) is detected; first run falls back to DEFAULT_UI_LANGUAGE. */
export const MOLINK_DETECTION_ORDER = ['localStorage'] as const

/**
 * One-time cleanup for installs whose detector already cached `ja` from the
 * OS list before this fix. Only clears a `ja` that the user never chose
 * (marker missing), then sets the marker.
 */
export function repairCachedLanguage(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined): void {
  if (!storage) return
  const marker = 'molink.i18n.v1'
  if (storage.getItem(marker)) return
  const cached = storage.getItem('i18nextLng')
  if (cached && cached !== DEFAULT_UI_LANGUAGE && !storage.getItem('molink.i18n.userPicked')) {
    storage.removeItem('i18nextLng')
  }
  storage.setItem(marker, '1')
}

/** Call when the user picks a language in Appearance, so the repair never undoes it. */
export function markLanguageUserPicked(storage: Pick<Storage, 'setItem'> | undefined): void {
  storage?.setItem('molink.i18n.userPicked', '1')
}

/**
 * MoLink UI strings, merged into every locale at init (`addResourceBundle`),
 * so upstream locale JSON never changes. Locales without an entry fall back
 * to zh-Hans/en through i18next's fallback chain.
 */
export const MOLINK_MESSAGES: Record<string, Record<string, string>> = {
  'zh-Hans': {
    'molink.thinking.label': '推理强度',
    'molink.thinking.default': '模型默认',
    'molink.thinking.defaultDesc': '不指定推理强度，由模型决定',
    'molink.thinking.xhighDesc': '适用于需要深入推理的长任务',
    'molink.login.title': '登录 MoLink',
    'molink.login.description': '用 MoLink 账号登录后即可使用，余额、分组和模型都和网站同步。',
    'molink.login.browser': '在浏览器中登录',
    'molink.login.waiting': '请在浏览器中完成登录并点「授权」…',
    'molink.login.cancel': '取消',
    'molink.login.pasteToggle': '用访问令牌登录',
    'molink.login.pasteTitle': '粘贴访问令牌',
    'molink.login.pasteHint': '在 MoLink「安全设置 → 访问令牌」新建令牌，勾选「个人资料：读取」与「API 密钥：读取 / 写入 / 查看」，然后粘贴到这里。',
    'molink.login.pastePlaceholder': 'nap_…',
    'molink.login.pasteSubmit': '登录',
    'molink.login.openTokenPage': '打开访问令牌页面',
    'molink.login.noAccount': '还没有账号？',
    'molink.login.register': '注册 MoLink',
    'molink.login.otherProviders': '使用其他 AI 服务',
    'molink.balance.label': '余额',
    'molink.balance.topUp': '充值',
    'molink.balance.unavailable': '余额不可用',
    'molink.balance.signIn': '登录 MoLink',
    'molink.balance.reSignIn': '重新登录',
    'molink.groups.title': 'MoLink 分组',
    'molink.groups.add': '添加分组',
    'molink.groups.connecting': '正在准备分组…',
    'molink.groups.empty': '这个分组暂时没有可用的对话模型',
    'molink.groups.ratio': '倍率 {{ratio}}',
    'molink.account.signOut': '退出 MoLink',
    'molink.account.title': 'MoLink 账户',
    'molink.account.signedIn': '已登录',
    'molink.account.signedOut': '未登录',
    'molink.account.expired': '登录已失效',
    'molink.account.offline': '暂时无法获取账户信息',
    'molink.account.loading': '正在同步账户…',
    'molink.account.group': '账户分组',
    'molink.account.connected': '已连接分组',
    'molink.account.refresh': '刷新账户',
    'molink.account.low': '余额不足 $1',
    'molink.account.empty': '余额已用完',
    'molink.account.loginFailed': '登录未完成，请重试',
    'molink.account.logoutHint': '退出将移除本机的 MoLink 登录信息和分组连接。退出后需重新授权。',
    'molink.account.logoutFailed': '退出未完成，请刷新账户后重试。',
    'molink.menu.logout': '退出登录',
    'molink.menu.checkin': '每日签到',
    'molink.checkin.available': '领取奖励',
    'molink.checkin.checked': '今日已签到',
    'molink.checkin.authorize': '重新授权',
    'molink.checkin.authorizeHint': '首次使用需补充签到权限，授权后回来领取。',
    'molink.checkin.error': '刷新状态',
    'molink.checkin.errorHint': '签到结果未确认，请刷新后再试。',
    'molink.checkin.limited': '稍后重试',
    'molink.checkin.verify': '请完成验证',
    'molink.checkin.verifying': '正在加载验证…',
    'molink.checkin.verificationFailed': '重新验证',
    'molink.checkin.verifyHint': '验证未完成，尚未提交签到。请检查网络后重试。',
    'molink.checkin.cancel': '取消验证',
    'molink.checkin.loading': '查询中…',
    'molink.checkin.claiming': '签到中…',
    'molink.menu.announcements': '公告',
    'molink.menu.unreadAnnouncements': '有未读公告',
    'molink.menu.unread': '未读',
    'molink.menu.theme': '主题',
    'molink.menu.system': '跟随系统',
    'molink.menu.advancedColors': '高级配色',
    'molink.menu.languageError': '语言设置未完全同步，请重试。',
    'molink.update.failed': '版本 {{version}} 下载失败，将自动重试',
    // Upstream key, overridden: the panel shows MoLink website announcements.
    'sidebar.whatsNew': '公告',
    'molink.update.available': '发现新版本 {{version}}',
    'molink.update.downloading': '正在下载 {{version}}… {{percent}}%',
    'molink.update.ready': '新版本 {{version}} 已下载，重启即可更新',
    'molink.update.restart': '立即更新',
  },
  en: {
    'molink.thinking.label': 'Reasoning effort',
    'molink.thinking.default': 'Model default',
    'molink.thinking.defaultDesc': 'Let the model choose its reasoning effort',
    'molink.thinking.xhighDesc': 'Deeper reasoning for long, complex tasks',
    'molink.login.title': 'Sign in to MoLink',
    'molink.login.description': 'Sign in with your MoLink account. Balance, groups and models stay in sync with the website.',
    'molink.login.browser': 'Sign in with browser',
    'molink.login.waiting': 'Finish signing in in your browser and click Authorize…',
    'molink.login.cancel': 'Cancel',
    'molink.login.pasteToggle': 'Use an access token',
    'molink.login.pasteTitle': 'Paste an access token',
    'molink.login.pasteHint': 'In MoLink, open Security settings → Access tokens, create a token with Profile: read and API keys: read / write / reveal, and paste it here.',
    'molink.login.pastePlaceholder': 'nap_…',
    'molink.login.pasteSubmit': 'Sign in',
    'molink.login.openTokenPage': 'Open the access token page',
    'molink.login.noAccount': 'No account yet?',
    'molink.login.register': 'Sign up for MoLink',
    'molink.login.otherProviders': 'Use another AI provider',
    'molink.balance.label': 'Balance',
    'molink.balance.topUp': 'Top up',
    'molink.balance.unavailable': 'Balance unavailable',
    'molink.balance.signIn': 'Sign in to MoLink',
    'molink.balance.reSignIn': 'Sign in again',
    'molink.groups.title': 'MoLink groups',
    'molink.groups.add': 'Add group',
    'molink.groups.connecting': 'Preparing group…',
    'molink.groups.empty': 'This group has no chat models yet',
    'molink.groups.ratio': 'Ratio {{ratio}}',
    'molink.account.signOut': 'Sign out of MoLink',
    'molink.account.title': 'MoLink account',
    'molink.account.signedIn': 'Signed in',
    'molink.account.signedOut': 'Signed out',
    'molink.account.expired': 'Sign-in expired',
    'molink.account.offline': 'Account information unavailable',
    'molink.account.loading': 'Syncing account…',
    'molink.account.group': 'Account group',
    'molink.account.connected': 'Connected groups',
    'molink.account.refresh': 'Refresh account',
    'molink.account.low': 'Less than $1 left',
    'molink.account.empty': 'Balance depleted',
    'molink.account.loginFailed': 'Sign-in incomplete. Try again.',
    'molink.account.logoutHint': 'Signing out removes your MoLink credentials and group connections on this device. You’ll need to sign in again.',
    'molink.account.logoutFailed': 'Could not sign out. Refresh your account and retry.',
    'molink.menu.logout': 'Sign out',
    'molink.menu.checkin': 'Daily check-in',
    'molink.checkin.available': 'Claim',
    'molink.checkin.checked': 'Checked in today',
    'molink.checkin.authorize': 'Authorize',
    'molink.checkin.authorizeHint': 'Authorize check-in once, then return to claim your reward.',
    'molink.checkin.error': 'Refresh status',
    'molink.checkin.errorHint': 'Could not confirm check-in. Refresh before retrying.',
    'molink.checkin.limited': 'Try again later',
    'molink.checkin.verify': 'Complete verification',
    'molink.checkin.verifying': 'Loading verification…',
    'molink.checkin.verificationFailed': 'Retry verification',
    'molink.checkin.verifyHint': 'Verification did not finish. No claim was sent. Check your connection and retry.',
    'molink.checkin.cancel': 'Cancel verification',
    'molink.checkin.loading': 'Checking…',
    'molink.checkin.claiming': 'Claiming…',
    'molink.menu.announcements': 'Announcements',
    'molink.menu.unreadAnnouncements': 'Unread announcements',
    'molink.menu.unread': 'Unread',
    'molink.menu.theme': 'Theme',
    'molink.menu.system': 'Use system setting',
    'molink.menu.advancedColors': 'Advanced colors',
    'molink.menu.languageError': 'Could not sync the language setting. Try again.',
    'molink.update.failed': 'Download failed for {{version}}. Retrying automatically.',
    'sidebar.whatsNew': 'Announcements',
    'molink.update.available': 'Version {{version}} is available',
    'molink.update.downloading': 'Downloading {{version}}… {{percent}}%',
    'molink.update.ready': 'Version {{version}} downloaded — restart to update',
    'molink.update.restart': 'Update now',
  },
}
