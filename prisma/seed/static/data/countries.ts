export const COUNTRIES = [
  // TIER_3 — India
  { countryCode: 'IN', name: 'India', currencyCode: 'INR', currencySymbol: '₹', countryFlagEmoji: '🇮🇳', countryPhoneExtension: '+91', nationalLanguage: 'hi', timezone: 'Asia/Kolkata', market: 'TIER_3' },
  // TIER_1 — Global
  { countryCode: 'US', name: 'United States', currencyCode: 'USD', currencySymbol: '$', countryFlagEmoji: '🇺🇸', countryPhoneExtension: '+1', nationalLanguage: 'en', timezone: 'America/New_York', market: 'TIER_1' },
  { countryCode: 'GB', name: 'United Kingdom', currencyCode: 'GBP', currencySymbol: '£', countryFlagEmoji: '🇬🇧', countryPhoneExtension: '+44', nationalLanguage: 'en', timezone: 'Europe/London', market: 'TIER_1' },
  { countryCode: 'AE', name: 'United Arab Emirates', currencyCode: 'AED', currencySymbol: 'د.إ', countryFlagEmoji: '🇦🇪', countryPhoneExtension: '+971', nationalLanguage: 'ar', timezone: 'Asia/Dubai', market: 'TIER_1' },
  { countryCode: 'SG', name: 'Singapore', currencyCode: 'SGD', currencySymbol: 'S$', countryFlagEmoji: '🇸🇬', countryPhoneExtension: '+65', nationalLanguage: 'en', timezone: 'Asia/Singapore', market: 'TIER_1' },
  { countryCode: 'MY', name: 'Malaysia', currencyCode: 'MYR', currencySymbol: 'RM', countryFlagEmoji: '🇲🇾', countryPhoneExtension: '+60', nationalLanguage: 'ms', timezone: 'Asia/Kuala_Lumpur', market: 'TIER_1' },
  // TIER_2 — Europe (eurozone)
  { countryCode: 'AT', name: 'Austria', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇦🇹', countryPhoneExtension: '+43', nationalLanguage: 'de', timezone: 'Europe/Vienna', market: 'TIER_2' },
  { countryCode: 'BE', name: 'Belgium', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇧🇪', countryPhoneExtension: '+32', nationalLanguage: 'nl', timezone: 'Europe/Brussels', market: 'TIER_2' },
  { countryCode: 'BG', name: 'Bulgaria', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇧🇬', countryPhoneExtension: '+359', nationalLanguage: 'bg', timezone: 'Europe/Sofia', market: 'TIER_2' },
  { countryCode: 'HR', name: 'Croatia', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇭🇷', countryPhoneExtension: '+385', nationalLanguage: 'hr', timezone: 'Europe/Zagreb', market: 'TIER_2' },
  { countryCode: 'CY', name: 'Cyprus', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇨🇾', countryPhoneExtension: '+357', nationalLanguage: 'el', timezone: 'Asia/Nicosia', market: 'TIER_2' },
  { countryCode: 'EE', name: 'Estonia', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇪🇪', countryPhoneExtension: '+372', nationalLanguage: 'et', timezone: 'Europe/Tallinn', market: 'TIER_2' },
  { countryCode: 'FI', name: 'Finland', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇫🇮', countryPhoneExtension: '+358', nationalLanguage: 'fi', timezone: 'Europe/Helsinki', market: 'TIER_2' },
  { countryCode: 'FR', name: 'France', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇫🇷', countryPhoneExtension: '+33', nationalLanguage: 'fr', timezone: 'Europe/Paris', market: 'TIER_2' },
  { countryCode: 'DE', name: 'Germany', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇩🇪', countryPhoneExtension: '+49', nationalLanguage: 'de', timezone: 'Europe/Berlin', market: 'TIER_2' },
  { countryCode: 'GR', name: 'Greece', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇬🇷', countryPhoneExtension: '+30', nationalLanguage: 'el', timezone: 'Europe/Athens', market: 'TIER_2' },
  { countryCode: 'IE', name: 'Ireland', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇮🇪', countryPhoneExtension: '+353', nationalLanguage: 'en', timezone: 'Europe/Dublin', market: 'TIER_2' },
  { countryCode: 'IT', name: 'Italy', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇮🇹', countryPhoneExtension: '+39', nationalLanguage: 'it', timezone: 'Europe/Rome', market: 'TIER_2' },
  { countryCode: 'LV', name: 'Latvia', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇱🇻', countryPhoneExtension: '+371', nationalLanguage: 'lv', timezone: 'Europe/Riga', market: 'TIER_2' },
  { countryCode: 'LT', name: 'Lithuania', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇱🇹', countryPhoneExtension: '+370', nationalLanguage: 'lt', timezone: 'Europe/Vilnius', market: 'TIER_2' },
  { countryCode: 'LU', name: 'Luxembourg', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇱🇺', countryPhoneExtension: '+352', nationalLanguage: 'fr', timezone: 'Europe/Luxembourg', market: 'TIER_2' },
  { countryCode: 'MT', name: 'Malta', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇲🇹', countryPhoneExtension: '+356', nationalLanguage: 'mt', timezone: 'Europe/Malta', market: 'TIER_2' },
  { countryCode: 'NL', name: 'Netherlands', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇳🇱', countryPhoneExtension: '+31', nationalLanguage: 'nl', timezone: 'Europe/Amsterdam', market: 'TIER_2' },
  { countryCode: 'PT', name: 'Portugal', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇵🇹', countryPhoneExtension: '+351', nationalLanguage: 'pt', timezone: 'Europe/Lisbon', market: 'TIER_2' },
  { countryCode: 'SK', name: 'Slovakia', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇸🇰', countryPhoneExtension: '+421', nationalLanguage: 'sk', timezone: 'Europe/Bratislava', market: 'TIER_2' },
  { countryCode: 'SI', name: 'Slovenia', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇸🇮', countryPhoneExtension: '+386', nationalLanguage: 'sl', timezone: 'Europe/Ljubljana', market: 'TIER_2' },
  { countryCode: 'ES', name: 'Spain', currencyCode: 'EUR', currencySymbol: '€', countryFlagEmoji: '🇪🇸', countryPhoneExtension: '+34', nationalLanguage: 'es', timezone: 'Europe/Madrid', market: 'TIER_2' },
] as const;

export const MARKETS = [
  { key: 'TIER_1', name: 'Global', defaultCurrencyCode: 'USD', isActive: true },
  { key: 'TIER_2', name: 'Europe', defaultCurrencyCode: 'EUR', isActive: true },
  { key: 'TIER_3', name: 'India', defaultCurrencyCode: 'INR', isActive: true },
  { key: 'TIER_4', name: 'Tier 4', defaultCurrencyCode: 'USD', isActive: false },
] as const;
