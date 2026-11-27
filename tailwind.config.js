/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        background: 'var(--color-background)',
        'background-dark': 'var(--color-background-dark)',
        foreground: 'var(--color-foreground)',
        primary: 'var(--color-primary)',
        heading: 'var(--color-heading)',
        card: 'var(--color-card)',
        button: 'var(--color-button)',
        'button-text': 'var(--color-button-text)',
        navigation: 'var(--color-navigation)',
        footer: 'var(--color-footer)',
        'footer-text': 'var(--color-footer-text)',
        secondary: 'var(--color-secondary)',
        accent: 'var(--color-accent)',
        muted: 'var(--color-muted)',
        border: 'var(--color-border)',
        ivory: '#F5F1E8',
        'soft-white': '#FAFAF8',
        beige: '#D8CBB8',
        taupe: '#A99B89',
        'warm-gray': '#77736C',
        charcoal: '#202020',
      },
      backgroundColor: {
        primary: 'var(--color-primary-background)',
        white: 'var(--color-card)',
        'soft-white': 'var(--color-background)',
        'gray-50': 'var(--color-secondary)',
        'gray-100': 'var(--color-secondary)',
        'gray-900': 'var(--color-button)',
      },
      textColor: {
        'gray-900': 'var(--color-primary)',
        'gray-800': 'var(--color-primary)',
        'gray-700': 'var(--color-primary)',
        'gray-600': 'var(--color-muted)',
        'gray-500': 'var(--color-muted)',
        'gray-400': 'var(--color-muted)',
      },
      borderColor: {
        'gray-200': 'var(--color-border)',
        'gray-300': 'var(--color-border)',
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', '"Playfair Display"', 'Georgia', 'serif'],
        sans: ['Inter', 'Manrope', 'system-ui', 'sans-serif'],
      },
      letterSpacing: {
        'ultra-wide': '0.2em',
        'wide-sm': '0.1em',
      },
      spacing: {
        18: '4.5rem',
        88: '22rem',
      },
      animation: {
        'fade-in': 'fadeIn 0.8s ease forwards',
        'fade-up': 'fadeUp 0.8s ease forwards',
        'scale-slow': 'scaleSlow 20s ease-out forwards',
        'scroll-bounce': 'scrollBounce 2s ease-in-out infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        fadeUp: {
          '0%': { opacity: '0', transform: 'translateY(30px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        scaleSlow: {
          '0%': { transform: 'scale(1.1)' },
          '100%': { transform: 'scale(1)' },
        },
        scrollBounce: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(8px)' },
        },
      },
    },
  },
  plugins: [],
};
