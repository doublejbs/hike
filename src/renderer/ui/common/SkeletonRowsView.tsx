interface Props {
  rows?: number;
}

const WIDTHS = ['72%', '54%', '86%', '61%', '78%', '45%'];

export const SkeletonRowsView = ({ rows = 4 }: Props) => (
  <div className="skeleton-rows" aria-busy="true" aria-label="불러오는 중">
    {Array.from({ length: rows }, (_, index) => (
      <div key={index} className="skeleton" style={{ width: WIDTHS[index % WIDTHS.length] }} />
    ))}
  </div>
);
