export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="28"
        y="28"
        width="456"
        height="456"
        rx="96"
        fill="#111622"
        stroke="#283548"
        strokeWidth="12"
      />
      <path
        d="M112 192 V132 A20 20 0 0 1 132 112 H192"
        fill="none"
        stroke="#38BDF8"
        strokeWidth="26"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M320 112 H380 A20 20 0 0 1 400 132 V192"
        fill="none"
        stroke="#38BDF8"
        strokeWidth="26"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M400 320 V380 A20 20 0 0 1 380 400 H320"
        fill="none"
        stroke="#38BDF8"
        strokeWidth="26"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M192 400 H132 A20 20 0 0 1 112 380 V320"
        fill="none"
        stroke="#38BDF8"
        strokeWidth="26"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="148"
        y="148"
        width="216"
        height="216"
        rx="48"
        fill="#192233"
        stroke="#475569"
        strokeWidth="10"
      />
      <circle cx="256" cy="256" r="58" fill="#EF4444" />
      <circle cx="256" cy="256" r="20" fill="#FCA5A5" />
    </svg>
  );
}

