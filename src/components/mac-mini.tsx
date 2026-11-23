export function MacMini({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 460 275" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="rm-chassis-top" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fbfbfc" />
          <stop offset=".42" stopColor="#e2e6e9" />
          <stop offset="1" stopColor="#b5bdc3" />
        </linearGradient>
        <linearGradient id="rm-chassis-front" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#adb5bd" />
          <stop offset=".22" stopColor="#d1d4d8" />
          <stop offset="1" stopColor="#8e969e" />
        </linearGradient>
        <linearGradient id="rm-chassis-side" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#aab4bc" />
          <stop offset="1" stopColor="#737f89" />
        </linearGradient>
        <radialGradient id="rm-hardware-shadow">
          <stop stopColor="#142630" stopOpacity=".29" />
          <stop offset="1" stopColor="#142630" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="230" cy="245" rx="213" ry="24" fill="url(#rm-hardware-shadow)" />
      <path d="M55 141 192 70q15-7 30-3l150 38v57l-146 75q-13 7-29 3L63 205q-15-4-15-17v-34q0-8 7-13z" fill="#485760" opacity=".32" />
      <path d="m224 185 178-79v49q0 10-10 16l-161 78-15-11z" fill="url(#rm-chassis-side)" stroke="#7f8b94" />
      <path d="m62 145 167 41v61q-6 2-16 0L61 207q-13-4-13-17v-32q0-11 14-13z" fill="url(#rm-chassis-front)" stroke="#919da5" />
      <path d="m57 140 155-80q12-6 25-3l151 38q11 3 13 10 1 5-8 10l-158 76q-12 6-27 2L60 154q-13-4-3-14z" fill="url(#rm-chassis-top)" stroke="#a9b3ba" />
      <path d="m61 142 152-78q12-6 24-3l149 38" fill="none" stroke="white" strokeOpacity=".85" />
      <path d="m75 168 126 33" fill="none" stroke="white" strokeOpacity=".35" />
      <g fill="#4c575e" stroke="#738089">
        <rect x="77" y="176" width="20" height="7" rx="3" transform="rotate(15 77 176)" />
        <rect x="106" y="184" width="20" height="7" rx="3" transform="rotate(15 106 184)" />
      </g>
      <circle cx="191" cy="219" r="3.5" fill="#edfff8" />
    </svg>
  );
}
