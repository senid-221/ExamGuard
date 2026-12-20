import type { SVGProps } from 'react';

type BrandLogoProps = {
  size?: 'sm' | 'lg';
  tagline?: boolean;
  className?: string;
};

function ShieldMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label="ExamGuard shield" {...props}>
      <defs>
        <linearGradient id="eg-cyan" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#1685ef" />
        </linearGradient>
      </defs>
      <path d="M32 3 55 12v17c0 15-9.5 25.8-23 32C18.5 54.8 9 44 9 29V12L32 3Z" fill="#102b63" stroke="url(#eg-cyan)" strokeWidth="3" />
      <path d="m18 19 14-7 14 7-14 7-14-7Z" fill="#fff" />
      <path d="M23 22v5c0 4 18 4 18 0v-5" fill="#dceeff" />
      <path d="M20 34h18" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
      <path d="m20 41 3.5 3.5 6-6" fill="none" stroke="#22d3ee" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M43 36v-2a5 5 0 0 1 10 0v2" fill="none" stroke="#22d3ee" strokeWidth="3" strokeLinecap="round" />
      <rect x="41" y="36" width="14" height="12" rx="3" fill="url(#eg-cyan)" stroke="#fff" strokeWidth="1.5" />
      <circle cx="48" cy="41" r="1.5" fill="#102b63" />
    </svg>
  );
}

export function BrandLogo({ size = 'sm', tagline = false, className = '' }: BrandLogoProps) {
  return (
    <div className={`brand-logo brand-logo-${size} ${className}`.trim()} aria-label="ExamGuard — Secure Online Examination System">
      <ShieldMark className="brand-logo-mark" />
      <span className="brand-logo-copy">
        <span className="brand-logo-name"><span>Exam</span><strong>Guard</strong></span>
        {tagline && <span className="brand-logo-tagline">SECURE ONLINE EXAMINATION SYSTEM</span>}
      </span>
    </div>
  );
}
