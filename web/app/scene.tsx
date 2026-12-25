/** Mount Rainier, the skyline and a ferry on the Sound. Decoration only. */
export default function Scene({
  wide = false,
}: {
  /** With more shore on both sides, for a low strip across a page. */
  wide?: boolean;
}) {
  const tree = (x: number, y: number, size: number) => (
    <path
      key={`${x}`}
      d={`M${x} ${y - size * 2.6}l${size * 0.55} ${size}h-${size * 0.2}l${size * 0.6} ${size}h-${size * 0.25}l${size * 0.6} ${size * 0.9}h-${size * 2.6}l${size * 0.6}-${size * 0.9}h-${size * 0.25}l${size * 0.6}-${size}h-${size * 0.2}z`}
    />
  );
  const towers = [
    [796, 176, 42], [844, 138, 34], [884, 104, 44], [934, 128, 30], [970, 74, 46], [1022, 92, 30], [1058, 60, 38],
  ];
  return (
    <svg
      className="scene"
      viewBox={wide ? "-1000 40 3440 520" : "0 0 1440 560"}
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#2b7a94" />
          <stop offset=".55" stopColor="#92bdcd" />
          <stop offset="1" stopColor="#f6cfae" />
        </linearGradient>
        <linearGradient id="sound" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#1f6580" />
          <stop offset="1" stopColor="#0c4a5b" />
        </linearGradient>
      </defs>
      <rect x="-1000" width="3440" height="560" fill="url(#sky)" />
      <circle cx="930" cy="196" r="44" fill="#fbe6cf" opacity=".9" />
      <path d="M860 400 1100 178q30-22 62 0l34 30 30-10 214 202z" fill="#7fa5b8" />
      <path
        d="M1010 262l90-84q30-22 62 0l34 30 30-10 74 70-38-14-28 26-30-34-34 36-30-40-40 34-34-28z"
        fill="#fdfaf5"
      />
      <path d="M0 402q200-70 420-34t420-10 600 20v80H0z" fill="#4f8a86" />
      <g fill="#23566a">
        {towers.map(([x, height, width]) => (
          <rect key={x} x={x} y={424 - height} width={width} height={height} rx="2" />
        ))}
        <path transform="translate(236)" d="M496 424l10-128h8l10 128zM478 290q32-14 64 0l-14 14h-36zM507 246h6l3 34h-12z" />
      </g>
      <g fill="#f6cfae" opacity=".75">
        {towers.flatMap(([x, height, width]) =>
          [0, 1, 2].map((i) => (
            <rect
              key={`${x}-${i}`}
              x={x + 6 + ((i * 11) % (width - 12))}
              y={434 - height + i * 20}
              width="4"
              height="6"
            />
          )),
        )}
      </g>
      {wide && (
        <>
          <path
            d="M-1000 408q260-70 520-30t480 24v40h-1000zM1440 378q240 0 480 16t520 0v70h-1000z"
            fill="#4f8a86"
          />
          <g fill="#1d5a45">
            <path d="M-1000 436q300-40 1000 4v10h-1000zM1440 424q400-30 1000 8v20h-1000z" />
            {[
              -960, -900, -850, -700, -660, -610, -430, -380, -120, -70, -20, 1470, 1530, 1600,
              1760, 1810, 1980, 2040, 2100, 2260, 2320, 2390,
            ].map((x, i) => tree(x, 430, 14 + ((i * 7) % 11)))}
          </g>
        </>
      )}
      <g fill="#1d5a45">
        <path d="M0 440q120-44 300-26t230 14v20H0zM1040 436q200-34 400-14v30h-400z" />
        {[30, 72, 118, 160, 214, 262, 318, 372].map((x, i) => tree(x, 428, 15 + ((i * 7) % 11)))}
        {[1090, 1146, 1200, 1262, 1318, 1372, 1420].map((x, i) =>
          tree(x, 430, 14 + ((i * 5) % 10)),
        )}
      </g>
      <rect x="-1000" y="428" width="3440" height="132" fill="url(#sound)" />
      <g className="ferry">
        <path d="M700 478h170l-10 18H712z" fill="#1d5a45" />
        <path d="M716 462h138v16H716zM740 450h90v12h-90z" fill="#fdfaf5" />
        <path d="M776 438h10v12h-10zM796 442h7v8h-7z" fill="#1d5a45" />
        <path d="M724 467h122" stroke="#23566a" strokeWidth="5" strokeDasharray="6 5" />
      </g>
      <g fill="none" stroke="#92bdcd" strokeWidth="3" strokeLinecap="round" opacity=".55">
        <path d="M60 480q14-8 28 0t28 0 28 0M320 520q14-8 28 0t28 0 28 0 28 0M980 516q14-8 28 0t28 0 28 0M1240 486q14-8 28 0t28 0 28 0M600 530q14-8 28 0t28 0" />
      </g>
    </svg>
  );
}
