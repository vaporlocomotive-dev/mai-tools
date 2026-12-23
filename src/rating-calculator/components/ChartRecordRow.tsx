import {memo, ReactNode} from 'react';

import {ColumnType} from '../types';
import {AriaSort, ChartRecordCell} from './ChartRecordCell';

const SCORE_RECORD_ROW_CLASSNAME = 'scoreRecordRow';

const ASCENDING_DEFAULT_COLUMNS = new Set<ColumnType>([
  ColumnType.SONG_TITLE,
  ColumnType.VERSION,
  ColumnType.LEVEL,
]);

interface Props {
  className?: string;
  columns: ReadonlyArray<ColumnType>;
  renderCell: (col: ColumnType) => ReactNode;
  isHeading?: boolean;
  onClickCell?: (col: ColumnType) => void;
  sortedColumn?: ColumnType;
  sortReverse?: boolean;
}

export const ChartRecordRow = memo(
  ({
    className,
    columns,
    isHeading,
    renderCell,
    onClickCell,
    sortedColumn,
    sortReverse,
  }: Props) => {
    let rowClassName = SCORE_RECORD_ROW_CLASSNAME;
    if (className) {
      rowClassName += ' ' + className;
    }

    return (
      <tr className={rowClassName}>
        {columns.map((col, index) => {
          const defaultAscending = ASCENDING_DEFAULT_COLUMNS.has(col);
          const ariaSort: AriaSort | undefined =
            isHeading && onClickCell && col !== ColumnType.NO
              ? sortedColumn != null && col === sortedColumn
                ? (defaultAscending ? !sortReverse : Boolean(sortReverse))
                  ? 'ascending'
                  : 'descending'
                : 'none'
              : undefined;
          return (
            <ChartRecordCell
              key={index}
              column={col}
              isHeading={isHeading}
              onClickCell={onClickCell}
              ariaSort={ariaSort}
            >
              {renderCell(col)}
            </ChartRecordCell>
          );
        })}
      </tr>
    );
  },
);
