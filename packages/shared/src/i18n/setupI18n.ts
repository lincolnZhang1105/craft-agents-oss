import i18n, { type i18n as I18nInstance, type InitOptions } from "i18next";
import { LOCALE_REGISTRY } from "./registry";
import { SUPPORTED_LANGUAGE_CODES } from "./languages";
// OEM: MoLink defaults to Simplified Chinese and ignores the OS language list (see @molink/oem/i18n).
import { DEFAULT_UI_LANGUAGE } from "@molink/oem/brand";
import { MOLINK_DETECTION_ORDER, MOLINK_MESSAGES, workbenchMessages } from "@molink/oem/i18n";

// Build i18next resources from the locale registry.
const resources = Object.fromEntries(
  Object.entries(LOCALE_REGISTRY).map(([code, entry]) => [
    code,
    // MoLink OEM: brand static resources only. Restore entry.messages for upstream UI.
    { translation: workbenchMessages(entry.messages) },
  ]),
);

// Safe as a boolean guard because init is synchronous (initImmediate: false).
// If async init is ever needed, replace with a promise-based singleton.
let initialized = false;

/**
 * Initialize i18next with bundled translations.
 * Call once at app startup. Pass `plugins` to add framework integrations
 * (e.g. initReactI18next for React apps, LanguageDetector for browser apps).
 */
export function setupI18n(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  plugins: any[] = [],
): I18nInstance {
  if (initialized) return i18n;

  let instance = i18n;
  for (const plugin of plugins) {
    instance = instance.use(plugin);
  }

  instance.init({
    resources,
    // OEM: with nothing cached, MoLink opens in Simplified Chinese (upstream: "en").
    fallbackLng: DEFAULT_UI_LANGUAGE,
    supportedLngs: [...SUPPORTED_LANGUAGE_CODES],
    interpolation: { escapeValue: false },
    initImmediate: false, // synchronous init — resources are bundled inline
    detection: {
      // OEM: upstream order ["localStorage", "navigator"] let Windows' "ja" win over zh-Hans-CN.
      order: [...MOLINK_DETECTION_ORDER],
      caches: ["localStorage"],
      lookupLocalStorage: "i18nextLng",
    },
  } as InitOptions);

  // OEM: MoLink UI strings live outside the upstream locale files.
  for (const [code, messages] of Object.entries(MOLINK_MESSAGES)) {
    instance.addResourceBundle(code, "translation", messages, true, false);
  }

  initialized = true;
  return i18n;
}

export { i18n };
