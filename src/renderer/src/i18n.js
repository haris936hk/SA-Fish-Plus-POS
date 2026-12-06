// i18n configuration for SA Fish Plus
// Implements bilingual support (English/Urdu)

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import en from './locales/en.json';
import ur from './locales/ur.json';

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      ur: { translation: ur }
    },
    supportedLngs: ['en', 'ur'],
    nonExplicitSupportedLngs: true,
    load: 'languageOnly',
    fallbackLng: 'en',
    debug: import.meta.env.DEV,
    interpolation: {
      escapeValue: false // React already escapes values
    },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage']
    }
  });

// Helper to get text direction for current language
export const getDirection = () => {
  return i18n.dir(i18n.language);
};

// Helper to check if current language is RTL
export const isRTL = () => {
  return i18n.dir(i18n.language) === 'rtl';
};

export default i18n;
