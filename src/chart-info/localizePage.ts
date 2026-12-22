import {applyDocumentLanguage, getInitialLanguage, Language} from '../common/lang';

const MessagesByLang = {
  [Language.en_US]: {
    title: 'Chart info',
    howtoHeading: 'How to use',
    chartInfoHeading: 'Chart info',
    bookmarklet: 'Convert maimai DX score to FiNALE score',
    analyze: 'Analyze',
    convert: 'Convert',
    sampleInputs: 'Sample inputs',
    totalNoteCount: 'TOTAL',
    resetLink: 'Reset',
    inputLabel: 'Chart score input',
    description: (convertText: string, analyzeText: string) => `
Method 1: automatic import
1. Create a bookmarklet from the link below.
2. Log in to maimai DX NET, and open a recently played song score page.
3. Use the bookmarklet. (Accept pop-up window if being asked.)
4. This page shall open with score data imported.

Method 2: manually paste score
1. Log in to maimai DX NET, and open a recently played song score page.
2. Select all and copy with Ctrl-C.
3. Paste the content into the text area at the top of this page.
4. Click "${convertText}" or "${analyzeText}".
`,
  },
  [Language.zh_TW]: {
    title: '譜面資訊',
    howtoHeading: '使用方式',
    chartInfoHeading: '譜面資訊',
    bookmarklet: '換算 maimai DX 成績為舊版分數',
    analyze: '分析',
    convert: '換算成舊版分數',
    sampleInputs: '範例輸入',
    totalNoteCount: '總計',
    resetLink: '重新輸入',
    inputLabel: '譜面成績輸入',
    description: (convertText: string, analyzeText: string) => `
使用方式一：自動代入成績
1. 把網頁下方的連結加入書籤
2. 登入 maimai DX NET，打開一個最近打過的歌曲成績
3. 使用書籤
4. 點擊「點我分析分數」
5. 分數資料會自動匯入

使用方式二：手動貼上成績 (僅限電腦版)
1. 登入 maimai DX net，打開一個最近打過的歌曲成績
2. 全選並用 Ctrl+C 複製
3. 貼到上面的文字欄。
4. 按下「${convertText}」或「${analyzeText}」
`,
  },
  [Language.ko_KR]: {
    title: '채보 정보',
    howtoHeading: '사용 방법',
    chartInfoHeading: '채보 정보',
    bookmarklet: 'maimai DX 점수를 FiNALE 점수로 변환',
    analyze: '분석',
    convert: '변환',
    sampleInputs: '예시 입력',
    totalNoteCount: '합계',
    resetLink: '초기화',
    inputLabel: '채보 점수 입력',
    description: (convertText: string, analyzeText: string) => `
방법 1: 자동 불러오기
1. 아래 링크를 북마크에 추가합니다.
2. maimai DX NET에 로그인하고 최근에 플레이한 곡의 점수 페이지를 엽니다.
3. 북마크를 실행합니다. (팝업이 뜨면 허용해 주세요.)
4. 점수 데이터가 입력된 상태로 이 페이지가 열립니다.

방법 2: 점수 직접 붙여넣기
1. maimai DX NET에 로그인하고 최근에 플레이한 곡의 점수 페이지를 엽니다.
2. Ctrl+C로 전체 선택 후 복사합니다.
3. 위의 입력란에 붙여넣습니다.
4. "${convertText}" 또는 "${analyzeText}" 버튼을 누릅니다.
`,
  },
};

export function performLocalization() {
  const lang = getInitialLanguage();
  const messages = MessagesByLang[lang] || MessagesByLang[Language.en_US];
  const setText = (id: string, text: string, byClass = false) => {
    const elem = byClass
      ? document.getElementsByClassName(id)[0]
      : document.getElementById(id);
    if (elem) {
      elem.textContent = text;
    }
  };

  applyDocumentLanguage(lang);
  document.title = messages.title;

  setText('howtoHeading', messages.howtoHeading);
  setText('chartInfoHeading', messages.chartInfoHeading);
  setText('bookmarklet', messages.bookmarklet);
  setText('analyze', messages.analyze);
  setText('convert', messages.convert);
  setText('sampleInputs', messages.sampleInputs);
  setText('totalNoteCount', messages.totalNoteCount, true);
  setText('resetLink', messages.resetLink);
  setText('description', messages.description(messages.convert, messages.analyze));
  const input = document.querySelector('.input') as HTMLTextAreaElement | null;
  if (input) {
    if (typeof input.setAttribute === 'function') {
      input.setAttribute('aria-label', messages.inputLabel);
    } else {
      (input as HTMLTextAreaElement & {ariaLabel?: string}).ariaLabel = messages.inputLabel;
    }
  }
}
