import {Difficulty, getDifficultyShortName} from '../common/difficulties';
import {Language} from '../common/lang';
import {PlateType, ProgressByDifficulty, VersionInfo} from './plate_info';
import {PlateProgressTableCell} from './PlateProgressTableCell';

const MessagesByLang = {
  [Language.en_US]: {
    total: 'Total',
  },
  [Language.zh_TW]: {
    total: '總計',
  },
  [Language.ko_KR]: {
    total: '합계',
  },
};

interface Props {
  activeDifficulties: Difficulty[];
  songCount: Record<Difficulty, number>;
  progressByPlate: Record<PlateType, ProgressByDifficulty>;
  plateNames: VersionInfo['plate_name'];
  selectedDifficulty: Difficulty | null;
  selectedPlateType: PlateType | null;
  selectPlateAndDifficulty: (plate: PlateType, d: Difficulty) => void;
  lang?: Language;
}

export function PlateProgressTable(props: Props) {
  const {
    activeDifficulties,
    songCount,
    plateNames,
    progressByPlate,
    selectedDifficulty,
    selectedPlateType,
    selectPlateAndDifficulty,
    lang = Language.en_US,
  } = props;
  const messages = MessagesByLang[lang] ?? MessagesByLang[Language.en_US];
  return (
    <table>
      <thead>
        <tr>
          <th></th>
          {activeDifficulties.map((d, idx) => (
            <PlateProgressTableCell key={idx} useTh value={getDifficultyShortName(d)} d={d} />
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">{messages.total}</th>
          {activeDifficulties.map((d, idx) => (
            <PlateProgressTableCell key={idx} value={songCount[d]} d={d} />
          ))}
        </tr>
        {Object.keys(progressByPlate).map((plateType) => {
          const plateName = plateNames[plateType as PlateType];
          const progressByDifficulty = progressByPlate[plateType as PlateType];
          return (
            <tr key={plateType}>
              <th scope="row">{plateName}</th>
              {activeDifficulties.map((d, idx) => (
                <PlateProgressTableCell
                  key={idx}
                  className={songCount[d] === progressByDifficulty[d][1].length ? 'done' : 'undone'}
                  plateType={plateType as PlateType}
                  value={progressByDifficulty[d][1].length}
                  d={d}
                  ariaLabel={`${plateName} ${getDifficultyShortName(d)}: ${progressByDifficulty[d][1].length}/${songCount[d]}`}
                  selected={d === selectedDifficulty && plateType === selectedPlateType}
                  onClick={selectPlateAndDifficulty}
                />
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
