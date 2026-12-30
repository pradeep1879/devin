// A small isometric drawing used on the setup and sign-in screens.
export function Blueprint() {
  return (
    <svg
      className="blueprint"
      aria-hidden="true"
      viewBox="0 0 480 300"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
    >
      <defs>
        <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="8" cy="8" r="1" stroke="none" fill="#39423f" />
        </pattern>
        <pattern id="etch" width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M0 0V5" stroke="#539b80" opacity=".65" />
        </pattern>
      </defs>
      <path fill="url(#dots)" stroke="none" d="M0 0h480v300H0z" />
      <g stroke="#45675c">
        <path d="m24 152 80 40h56m-16-90H80l-48-24m296 50h56l56-28M319 196h65l56 28m-324 37 124-62 129 64" />
        <path
          strokeDasharray="4 4"
          d="M240 16v252M48 116l336 168M400 116 80 276M144 70v140m192-140v140"
        />
      </g>
      <g fill="#151b19">
        {[
          [24, 152],
          [32, 78],
          [440, 100],
          [440, 224],
          [116, 261],
          [369, 263],
        ].map(([x, y]) => (
          <circle key={x + ":" + y} cx={x} cy={y} r="4" />
        ))}
      </g>
      {[190, 142, 94].map((y, i) => (
        <g key={y} transform={"translate(240 " + y + ")"}>
          <path d="m-100 0 100 50L100 0v14L0 64l-100-50z" fill="#152922" />
          <path d="m-100 0 100 50v14l-100-50z" fill="url(#etch)" />
          <path
            d="M-100 0 0-50 100 0 0 50z"
            fill={i === 2 ? "#91eac5" : "#203f33"}
          />
          <path d="M0 50v14m64-38 9-4m5-3 9-4" strokeWidth="2" />
        </g>
      ))}
      <g
        transform="matrix(1 .5 -1 .5 240 94)"
        stroke="#152922"
        strokeLinecap="round"
        strokeWidth="5"
      >
        <path d="m-19-10 11 10-11 11M0 11h17" />
      </g>
      <g strokeWidth="2">
        <path d="M95 49h14m-7-7v14m267 110h14m-7-7v14M414 58h9m-4-4v8M66 210h9m-4-4v8" />
      </g>
    </svg>
  );
}
