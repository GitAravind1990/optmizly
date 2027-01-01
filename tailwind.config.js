/** @type {import('tailwindcss').Config} */
module.exports = {
  // Dark styles follow a `dark` class on an ancestor, not the visitor's system setting. Nothing sets
  // that class yet: only the AI Visibility results have dark styles, and one dark panel inside a
  // light dashboard would look broken.
  darkMode: 'selector',
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#e0e0ff',
          100: '#ccccff',
          500: '#3333ff',
          600: '#0000ff',
          700: '#0000cc',
          900: '#000099',
        },
        amber: {
          400: '#fbbf24',
          500: '#f59e0b',
          600: '#d97706',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [require('@tailwindcss/typography')],
}
