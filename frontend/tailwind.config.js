/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F6F4EF',
        surface: '#FFFFFF',
        muted: '#EFECE5',
        border: {
          DEFAULT: '#E2DDD2',
          strong: '#CEC7B8',
        },
        ink: {
          DEFAULT: '#1B221E',
          secondary: '#4E5852',
          muted: '#6E7771',
        },
        forest: {
          50: '#EEF3F0',
          100: '#DAE5DE',
          200: '#B6CBBF',
          600: '#2E5C46',
          700: '#244A38',
          800: '#1D3E2E',
          900: '#162F23',
        },
        ember: {
          50: '#FCF1EC',
          100: '#F7DDD1',
          500: '#C45D2C',
          600: '#A94D22',
          700: '#8D3F1C',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'sans-serif',
        ],
      },
      boxShadow: {
        card: '0 1px 2px rgba(27, 34, 30, 0.04)',
        elevated: '0 8px 24px rgba(27, 34, 30, 0.08)',
      },
    },
  },
  plugins: [],
};
