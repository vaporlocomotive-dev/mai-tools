import {GameVersion, getVersionName, LATEST_VERSION} from '../common/game-version';
import {Language} from '../common/lang';
import {useLanguage} from '../common/lang-react';

const AriaLabelByLang: Record<Language, string> = {
  [Language.en_US]: 'Game Version',
  [Language.zh_TW]: '遊戲版本',
  [Language.ko_KR]: '게임 버전',
};

const VERSIONS = (function () {
  let a = ['0-1'];
  for (let i = 2; i <= GameVersion.FiNALE; i++) {
    a.push(i.toFixed(0));
  }
  a.push(`0-${GameVersion.FiNALE}`);
  for (let i = GameVersion.DX; i <= LATEST_VERSION; i++) {
    a.push(i.toFixed(0));
  }
  return a;
})();

interface Props {
  version: string;
  onChange: (evt: React.SyntheticEvent<HTMLSelectElement>) => void;
}

export function VersionSelect(props: Props) {
  const lang = useLanguage();
  const ariaLabel = AriaLabelByLang[lang] || AriaLabelByLang[Language.en_US];
  return (
    <select name="version" aria-label={ariaLabel} onChange={props.onChange} value={props.version}>
      {VERSIONS.map((ver, idx) => {
        const label = ver
          .split('-')
          .map((v) => getVersionName(parseInt(v)))
          .join(' - ');
        return (
          <option key={idx} value={ver}>
            {label}
          </option>
        );
      })}
    </select>
  );
}
