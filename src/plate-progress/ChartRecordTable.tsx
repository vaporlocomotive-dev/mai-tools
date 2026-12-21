import {ChartType} from '../common/chart-type';
import {Difficulty, getDifficultyClassName, getDifficultyName} from '../common/difficulties';
import {Language} from '../common/lang';
import {getSongNickname} from '../common/song-name-helper';
import {ChartRecordTableRow} from './ChartRecordTableRow';
import {PlateType, ProgressByDifficulty, VersionInfo} from './plate_info';

const MessagesByLang = {
  [Language.en_US]: {
    song: 'Song',
    chart: 'Chart',
    achv: 'Achv',
  },
  [Language.zh_TW]: {
    song: '樂曲',
    chart: '譜面',
    achv: '達成率',
  },
  [Language.ko_KR]: {
    song: '곡명',
    chart: '유형',
    achv: '정확도',
  },
};

interface Props {
  d: Difficulty | null;
  versionInfo: VersionInfo;
  plateType: PlateType;
  progressByPlate: Record<PlateType, ProgressByDifficulty>;
  lang?: Language;
}

export function ChartRecordTable(props: Props) {
  const {d, versionInfo, plateType, lang = Language.en_US} = props;
  if (typeof d !== 'number') {
    return null;
  }
  const progressByDifficulty = props.progressByPlate[props.plateType];
  if (!progressByDifficulty) {
    return null;
  }
  const progress = progressByDifficulty[props.d];
  const doneRecords = progress[1].slice().sort((a, b) => {
    return a.achievement === b.achievement ? 0 : a.achievement > b.achievement ? -1 : 1;
  });
  const undoneRecords = progress[0].slice().sort((a, b) => {
    return a.achievement === b.achievement ? 0 : a.achievement > b.achievement ? -1 : 1;
  });

  const playedDxSongs = new Set(
    progress[0]
      .concat(progress[1])
      .filter((r) => r.chartType === ChartType.DX)
      .map((r) => getSongNickname(r.songName, r.genre)),
  );
  const playedStdSongs = new Set(
    progress[0]
      .concat(progress[1])
      .filter((r) => r.chartType === ChartType.STANDARD)
      .map((r) => getSongNickname(r.songName, r.genre)),
  );
  const unplayedDxSongs = (
    props.d === Difficulty.ReMASTER
      ? props.versionInfo.dx_remaster_songs
      : props.versionInfo.dx_songs
  ).filter((s) => !playedDxSongs.has(s));
  const unplayedStdSongs = (
    props.d === Difficulty.ReMASTER
      ? props.versionInfo.std_remaster_songs
      : props.versionInfo.std_songs
  ).filter((s) => !playedStdSongs.has(s));

  const diffClass = getDifficultyClassName(d);
  const diffName = getDifficultyName(d);
  const plateName = versionInfo.plate_name[plateType];
  const messages = MessagesByLang[lang] ?? MessagesByLang[Language.en_US];

  // Highlight sort column based on plateType
  return (
    <>
      <h3>
        {lang === Language.zh_TW ? (
          <>
            {plateName} 的 <span className={diffClass}>{diffName}</span> 成績
          </>
        ) : lang === Language.ko_KR ? (
          <>
            {plateName} <span className={diffClass}>{diffName}</span> 기록
          </>
        ) : (
          <>
            <span className={diffClass}>{diffName}</span> scores for {plateName}
          </>
        )}
      </h3>
      <table>
        <thead>
          <tr>
            <th>{messages.song}</th>
            <th>{messages.chart}</th>
            <th>{(plateType === 'CLEAR' || plateType === 'SSS' ? '▸ ' : '') + messages.achv}</th>
            <th>{plateType === 'FC' ? '▸ ' : ''}FC</th>
            <th>{plateType === 'AP' ? '▸ ' : ''}AP</th>
            <th>{plateType === 'FSD' ? '▸ ' : ''}Sync</th>
          </tr>
        </thead>
        <tbody>
          {doneRecords.map((r) => {
            const nickname = getSongNickname(r.songName, r.genre);
            return (
              <ChartRecordTableRow
                key={`${nickname}-${r.chartType}`}
                songNickname={nickname}
                chartType={r.chartType}
                done
                r={r}
              />
            );
          })}
          <tr>
            <th colSpan={6}>- - - - - - - -</th>
          </tr>
          {undoneRecords.map((r) => {
            const nickname = getSongNickname(r.songName, r.genre);
            return (
              <ChartRecordTableRow
                key={`${nickname}-${r.chartType}`}
                songNickname={nickname}
                chartType={r.chartType}
                r={r}
              />
            );
          })}
          {unplayedStdSongs.map((songName) => {
            return (
              <ChartRecordTableRow
                key={`${songName}-${ChartType.STANDARD}`}
                songNickname={songName}
                chartType={ChartType.STANDARD}
              />
            );
          })}
          {unplayedDxSongs.map((songName) => {
            return (
              <ChartRecordTableRow
                key={`${songName}-${ChartType.DX}`}
                songNickname={songName}
                chartType={ChartType.DX}
              />
            );
          })}
        </tbody>
      </table>
    </>
  );
}
