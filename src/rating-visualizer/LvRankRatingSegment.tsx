import {KeyboardEvent, memo, useCallback} from 'react';

import {GameVersion} from '../common/game-version';

interface LvRankRatingSegmentProps {
  gameVer?: GameVersion;
  minAchv: number;
  minLv: number;
  minFactor: number;
  maxAchv: number;
  maxLv: number;
  maxFactor: number;
  heightUnit: number;
  title: string;
  highlightInterval: (min: number, max: number) => void;
}

export const LvRankRatingSegment = memo(
  ({
    gameVer,
    minAchv,
    minLv,
    minFactor,
    maxAchv,
    maxLv,
    maxFactor,
    heightUnit,
    title,
    highlightInterval,
  }: LvRankRatingSegmentProps) => {
    const minRt = Math.floor(minLv * minAchv * minFactor);
    let maxRt = Math.floor(maxLv * maxAchv * maxFactor);
    if (
      gameVer != null &&
      gameVer >= GameVersion.CiRCLE &&
      title === 'SSS+'
    ) {
      maxRt += 1;
    }
    const hoverText = minRt < maxRt ? `${minRt} - ${maxRt}` : maxRt.toString();

    const handleClick = useCallback(() => {
      highlightInterval(minRt, maxRt);
    }, [minRt, maxRt, highlightInterval]);

    const handleKeyDown = useCallback(
      (evt: KeyboardEvent<HTMLDivElement>) => {
        if (evt.ctrlKey || evt.altKey || evt.metaKey || evt.shiftKey) {
          return;
        }
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          highlightInterval(minRt, maxRt);
        }
      },
      [minRt, maxRt, highlightInterval],
    );

    const style = {
      bottom: (minRt - 0.5) * heightUnit + 'px',
      height: (maxRt - minRt + 1) * heightUnit + 'px',
    };
    const className = 'ratingSegment segment' + title.replace('+', 'P');
    return (
      <div
        className={className}
        style={style}
        title={hoverText}
        tabIndex={0}
        role="button"
        onClick={handleClick}
        onKeyDown={handleKeyDown}
      >
        <div className="ratingSegmentLabel">{title}</div>
      </div>
    );
  },
);
