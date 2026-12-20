import {createContext, useContext} from 'react';

import {getInitialLanguage, Language} from './lang';

export const LangContext = createContext<Language>(
  typeof location !== 'undefined' && typeof window !== 'undefined'
    ? getInitialLanguage()
    : Language.en_US,
);

export function useLanguage(): Language {
  return useContext(LangContext);
}
