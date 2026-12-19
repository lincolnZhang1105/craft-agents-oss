/**
 * MoLink brand constants: the single source of truth for every name, id, URL
 * and folder the OEM build changes. Upstream files marked `// OEM:` read these
 * instead of hardcoding Craft values. Must stay dependency-free: it is imported
 * by the Electron main process, the renderer, shared and server-core.
 */

/** User-visible product name (Craft's trademark policy forbids "Craft" in a fork's name). */
export const PRODUCT_NAME = 'MoLink Workbench'
/** Short name for constrained UI. */
export const PRODUCT_SHORT_NAME = 'Workbench'
export const APP_ID = 'com.getmolinkapi.workbench'
/** Folder under the user's home, kept apart from the official `~/.craft-agent`. */
export const CONFIG_DIR_NAME = '.molink-agent'
/** Custom URL scheme, kept apart from the official `craftagents://`. */
export const DEEPLINK_SCHEME = 'molink-workbench'
export const COMPANY_NAME = 'MoLink'

/** MoLink relay (new-api). */
export const MOLINK_ORIGIN = 'https://getmolinkapi.com'
export const MOLINK_API_BASE_URL = `${MOLINK_ORIGIN}/v1`
/** Browser page that issues the client's access token (new-api OEM domain client-authorize). */
export const MOLINK_AUTHORIZE_PATH = '/oem/client-authorize'
export const MOLINK_AUTHORIZE_CLIENT = 'craft'
/** Where users create an access token by hand for the paste fallback. */
export const MOLINK_ACCESS_TOKEN_SETTINGS_URL = `${MOLINK_ORIGIN}/security`
export const MOLINK_TOPUP_URL = `${MOLINK_ORIGIN}/wallet`
export const MOLINK_CHECKIN_WIDGET = `${MOLINK_ORIGIN}/api/user/oem/workbench/verify`
export const MOLINK_WEBSITE_URL = MOLINK_ORIGIN
export const MOLINK_SUPPORT_EMAIL = 'support@getmolinkapi.com'

/** Self-hosted electron-updater feed (generic provider). Never the official Craft feed. */
export const UPDATE_FEED_URL = `${MOLINK_ORIGIN}/downloads/workbench`

/** Default UI language: the i18n registry code for Simplified Chinese. */
export const DEFAULT_UI_LANGUAGE = 'zh-Hans'

/** Attribution kept to satisfy Apache-2.0 NOTICE and Craft's trademark policy ("Based on Craft Agents"). */
export const UPSTREAM_ATTRIBUTION = 'Based on Craft Agents (Apache-2.0) by Craft Docs Ltd.'
