import { useLanguage } from '../../context/LanguageContext';

// EN / עברית switch. Floats at the top-left by default; `inline` puts it in a
// page header instead (the setup screen, where the float covered the back arrow).
export default function LangButton({ inline = false }) {
  const { lang, setLang, t } = useLanguage();
  return (
    <button
      onClick={() => setLang(lang === 'en' ? 'he' : 'en')}
      className={`${inline ? 'flex-shrink-0' : 'fixed top-[calc(env(safe-area-inset-top)+0.5rem)] left-[calc(env(safe-area-inset-left)+0.5rem)] z-50 shadow-lg'} px-3 py-1 rounded-full bg-slate-700 border border-slate-600 text-slate-200 text-sm font-bold hover:bg-slate-600 transition-colors`}
      style={{ direction: 'ltr' }}
      data-lang-toggle
    >
      {t('langToggleLabel')}
    </button>
  );
}
