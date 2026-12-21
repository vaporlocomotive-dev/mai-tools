export const enum UserPreference {
  Language = 'MaiToolsLang',
  HeightUnit = 'visualizerHeightUnit',
  MinLv = 'visualizerMinLv',
  MinRank = 'visualizerMinRank',
  MaxLv = 'visualizerMaxLv',
  TableDisplay = 'visualizerTableDisplay',
  TargetRating = 'targetRating',
  InternalLvOverride = 'internalLvOverride',
  // Whether to include All Perfect when calculating candidate charts for rating.
  IncludeAllPerfect = 'includeAllPerfect',
}

export function loadUserPreference(key: UserPreference) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveUserPreference(key: UserPreference, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch (err) {
    console.warn('Failed to save user preference', key, err);
  }
}
