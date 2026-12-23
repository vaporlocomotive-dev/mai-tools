import {Fragment, SyntheticEvent} from 'react';

import {Language, saveLanguage, SUPPORTED_LANGUAGES} from '../lang';
import {useLanguage} from '../lang-react';
import {QueryParam} from '../query-params';

const LabelByLang: Record<Language, string> = {
  [Language.zh_TW]: '語言 (Language)：',
  [Language.en_US]: 'Language: ',
  [Language.ko_KR]: '언어 (Language): ',
};

const UIString = {
  [Language.zh_TW]: '繁體中文',
  [Language.en_US]: 'English',
  [Language.ko_KR]: '한국어',
};

export function LangSwitcher() {
  const lang = useLanguage();

  const handleClick = (evt: SyntheticEvent<HTMLAnchorElement>) => {
    saveLanguage(evt.currentTarget.dataset['lang'] as Language);
  };

  const getLangSwitchHref = (otherLang: Language) => {
    const qp = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
    qp.set(QueryParam.HostLanguage, otherLang);
    return '?' + qp.toString();
  };

  return (
    <div>
      {LabelByLang[lang] ?? LabelByLang[Language.en_US]}
      {SUPPORTED_LANGUAGES.map((otherLang) => (
        <Fragment key={otherLang}>
          {otherLang === lang ? (
            UIString[otherLang]
          ) : (
            <a
              href={getLangSwitchHref(otherLang)}
              data-lang={otherLang}
              onClick={handleClick}
            >
              {UIString[otherLang]}
            </a>
          )}
          &nbsp;
        </Fragment>
      ))}
    </div>
  );
}
