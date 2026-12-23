import type { Config } from 'tailwindcss';

/** Teeth Lab / تيث لاب design tokens. */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: '#2563EB', dark: '#1D4ED8', soft: '#EFF4FF' },
        teal: { DEFAULT: '#0F766E', dark: '#115E59', soft: '#ECFDF9' },
        ink: { DEFAULT: '#0F172A', muted: '#64748B' },
        line: '#E2E8F0',
        canvas: '#F8FAFC',
        surface: '#FFFFFF',
        success: { DEFAULT: '#16A34A', soft: '#F0FDF4', ink: '#15803D' },
        warning: { DEFAULT: '#D97706', soft: '#FFFBEB', ink: '#B45309' },
        danger: { DEFAULT: '#DC2626', soft: '#FEF2F2', ink: '#B91C1C' },
      },
      fontFamily: {
        sans: ['Inter', '"IBM Plex Sans Arabic"', 'system-ui', 'sans-serif'],
        num: ['Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: { lg: '10px', xl: '12px', '2xl': '14px' },
      boxShadow: {
        xs: '0 1px 2px 0 rgb(15 23 42 / 0.05)',
        pop: '0 12px 32px -8px rgb(15 23 42 / 0.18)',
      },
    },
  },
  plugins: [],
} satisfies Config;
