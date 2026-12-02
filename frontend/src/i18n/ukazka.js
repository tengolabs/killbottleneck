import i18n from 'i18next';
import cs from './cs/ukazka.json';
import en from './en/ukazka.json';

// Texts of the public demo (KB_DEMO=1). Imported only by DemoEnter and DemoBanner, so they travel in those
// chunks and never in the language bundle, which goes into /lite too (lite-bundle.js budget, 30 Nov 2026).
i18n.addResourceBundle('cs', 'ukazka', cs, true, true);
i18n.addResourceBundle('en', 'ukazka', en, true, true);
