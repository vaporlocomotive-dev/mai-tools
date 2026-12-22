import {SyntheticEvent, useCallback, useState} from 'react';

import {ChartRecord} from '../../common/chart-record';
import {Language} from '../../common/lang';
import {useLanguage} from '../../common/lang-react';
import {sanitizeChartRecords} from '../../common/security';
import {CommonMessages} from '../common-messages';

const MessagesByLang = {
  [Language.en_US]: {
    scoreInputHeading: 'Player Scores',
    scoreInputDescPrefix:
      'Please use "Analyze Self DX Rating" or "Analyze Friend\'s DX Rating" from ',
    bookmarketLinkLabel: 'maimai bookmarklets',
    scoreInputDescSuffix: ' to import scores.',
    importFromFile: 'Import from JSON file',
    uploadFile: 'Select file',
    invalidJson: 'Invalid JSON file. Please select a valid JSON file.',
    invalidScoreFormat: 'Invalid score data format. Expected a JSON array of records.',
    fileReadError: 'Failed to read the selected file.',
  },
  [Language.zh_TW]: {
    scoreInputHeading: '玩家成績輸入',
    scoreInputDescPrefix: '請用 ',
    bookmarketLinkLabel: 'maimai 書籤小工具',
    scoreInputDescSuffix: ' 中的「分析自己 DX Rating」或「分析好友 DX Rating」帶入資料。',
    importFromFile: '匯入 JSON 檔案',
    uploadFile: '選取檔案',
    invalidJson: 'JSON 檔案格式不正確，請選擇有效的 JSON 檔案。',
    invalidScoreFormat: '成績資料格式不正確，應為紀錄陣列。',
    fileReadError: '讀取檔案失敗。',
  },
  // TODO: update Korean translation
  [Language.ko_KR]: {
    scoreInputHeading: '플레이 기록',
    scoreInputDescPrefix: '아래 칸은 "',
    bookmarketLinkLabel: 'maimai 북마크',
    scoreInputDescSuffix:
      '의 "내 디럭스 레이팅 분석하기" 또는 "친구 디럭스 레이팅 분석하기"를 사용해서 채워주세요.',
    importFromFile: 'JSON 파일에서 가져오기',
    uploadFile: '파일 선택',
    invalidJson: 'JSON 파일이 올바르지 않습니다. 올바른 JSON 파일을 선택해 주세요.',
    invalidScoreFormat: '점수 데이터 형식이 올바르지 않습니다. 레코드 배열이어야 합니다.',
    fileReadError: '파일을 읽지 못했습니다.',
  },
};

interface Props {
  setPlayerScores: (records: ChartRecord[]) => void;
}

export const ScoreInput = ({setPlayerScores}: Props) => {
  const lang = useLanguage();
  const commonMessages = CommonMessages[lang];
  const messages = MessagesByLang[lang];
  const [showInput, setShowInput] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const handleRadioChange = useCallback((evt: SyntheticEvent<HTMLInputElement>) => {
    setShowInput(evt.currentTarget.value === '1');
    setFileError(null);
  }, []);

  const loadFromFile = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = (event) => {
      const element = event.target;
      if (!(element instanceof HTMLInputElement)) return;

      const file = element.files ? element.files[0] : undefined;
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        const data = event.target?.result;
        if (typeof data !== 'string') {
          setFileError(messages.fileReadError);
          return;
        }
        if (data.trim().length === 0) {
          setFileError(messages.invalidJson);
          return;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          console.error('ScoreInput error: invalid JSON file!');
          setFileError(messages.invalidJson);
          return;
        }
        const records = sanitizeChartRecords(parsed);
        if (!records || (Array.isArray(parsed) && parsed.length > 0 && records.length === 0)) {
          console.error('ScoreInput error: invalid score record format!');
          setFileError(messages.invalidScoreFormat);
          return;
        }

        setFileError(null);
        setPlayerScores(records);
      };
      reader.onerror = () => {
        console.error('ScoreInput error: failed to read file!');
        setFileError(messages.fileReadError);
      };
      reader.readAsText(file);
    };
    input.click();
  }, [setPlayerScores, messages]);
  return (
    <div className="w90">
      <h2 className="scoreInputHeading">{messages.scoreInputHeading}</h2>
      <form className="scoreInputSelector">
        <label className="radioLabel">
          <input
            className="radioInput"
            name="showScoreInput"
            value="0"
            type="radio"
            checked={!showInput}
            onChange={handleRadioChange}
          />
          {commonMessages.autofill}
        </label>
        <label className="radioLabel">
          <input
            className="radioInput"
            name="showScoreInput"
            value="1"
            type="radio"
            checked={showInput}
            onChange={handleRadioChange}
          />
          {messages.importFromFile}
        </label>
      </form>
      <div className={showInput ? 'hidden' : ''}>
        {messages.scoreInputDescPrefix}
        <a href="../#bookmarklets" target="_blank" rel="noopener noreferrer">
          {messages.bookmarketLinkLabel}
        </a>
        {messages.scoreInputDescSuffix}
      </div>
      {fileError != null && (
        <div className="error" role="alert">
          {fileError}
        </div>
      )}
      <div className={showInput ? '' : 'hidden'}>
        <div>
          {messages.scoreInputHeading}:{' '}
          <a href="https://gist.github.com/myjian/a978fda8821beca682ec3a726e17b780" target="_blank" rel="noopener noreferrer">
            {commonMessages.example}
          </a>
        </div>
        <button type="button" className="selectFileBtn" onClick={loadFromFile}>
          {messages.uploadFile}…
        </button>
      </div>
    </div>
  );
};
