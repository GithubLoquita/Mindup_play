import type { PatternCell } from '../shared/types.ts';

export function MindupLogoMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="10" fill="#090B10" stroke="#232A38" strokeWidth="1.5" />
      <path
        d="M8.5 25V11L15 18.5L21.5 11V25"
        stroke="#B6F500"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M25.5 25V12.5"
        stroke="#8B5CF6"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M22.5 15L25.5 11.5L28.5 15"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PatternCellSvg({ cell, size = 64 }: { cell: PatternCell; size?: number }) {
  const positions: Record<1 | 2 | 3, { x: number; y: number }[]> = {
    1: [{ x: 32, y: 32 }],
    2: [
      { x: 20, y: 32 },
      { x: 44, y: 32 },
    ],
    3: [
      { x: 32, y: 18 },
      { x: 20, y: 42 },
      { x: 44, y: 42 },
    ],
  };

  const renderShape = (x: number, y: number, idx: number) => {
    const transform = `rotate(${cell.rotation} ${x} ${y})`;
    switch (cell.shape) {
      case 'circle':
        return <circle key={idx} cx={x} cy={y} r={8.5} fill={cell.color} />;
      case 'square':
        return (
          <rect
            key={idx}
            x={x - 7.5}
            y={y - 7.5}
            width={15}
            height={15}
            rx={2.5}
            fill={cell.color}
            transform={transform}
          />
        );
      case 'triangle':
        return (
          <polygon
            key={idx}
            points={`${x},${y - 9} ${x - 8.5},${y + 7} ${x + 8.5},${y + 7}`}
            fill={cell.color}
            transform={transform}
          />
        );
      case 'diamond':
        return (
          <polygon
            key={idx}
            points={`${x},${y - 9.5} ${x + 8.5},${y} ${x},${y + 9.5} ${x - 8.5},${y}`}
            fill={cell.color}
            transform={transform}
          />
        );
    }
  };

  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className="block">
      {positions[cell.count].map((pt, i) => renderShape(pt.x, pt.y, i))}
    </svg>
  );
}
