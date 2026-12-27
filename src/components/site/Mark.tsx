/** Eight dots and a green one, from large to small: a C. */
export function Mark({ size = 26 }: { size?: number }) {
  const dots = [[178.98, 109.76, 48], [270.21, 153.08, 39], [352.11, 139.56, 30], [404.55, 99.49, 22]];
  return (
    <svg width={size} height={size} viewBox="44 44 424 424" fill="currentColor" aria-hidden="true">
      <circle cx="133" cy="256" r="57" fill="#8ac221" />
      {dots.flatMap(([x, away, r]) => [256 - away, 256 + away].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r={r} />))}
    </svg>
  );
}
