import {SyntheticEvent, useCallback} from 'react';

import {Language, SUPPORTED_LANGUAGES} from '../../common/lang';

const LangText = {
  [Language.zh_TW]: '繁體中文',
  [Language.en_US]: 'English',
  [Language.ko_KR]: '한국어',
};

const LabelText: Record<Language, string> = {
  [Language.en_US]: '🌐 Language:',
  [Language.zh_TW]: '🌐 介面語言：',
  [Language.ko_KR]: '🌐 언어:',
};

interface Props {
  activeLanguage: Language;
  changeLanguage: (lang: Language) => void;
}

export const LanguageChooser = ({activeLanguage, changeLanguage}: Props) => {
  const handleChange = useCallback(
    (evt: SyntheticEvent<HTMLSelectElement>) => {
      changeLanguage(evt.currentTarget.value as Language);
    },
    [changeLanguage],
  );
  return (
    <tr>
      <td>
        <label htmlFor="languageSelect">
          {LabelText[activeLanguage] || LabelText[Language.en_US]}
        </label>
      </td>
      <td>
        <select id="languageSelect" onChange={handleChange} value={activeLanguage}>
          {SUPPORTED_LANGUAGES.map((lang) => {
            const langText = LangText[lang];
            return (
              <option key={lang} value={lang}>
                {langText}
              </option>
            );
          })}
        </select>
      </td>
    </tr>
  );
};
