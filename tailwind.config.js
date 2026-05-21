/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'sans-serif'], // Set Inter as the default sans font
      },
      spacing: {
        '1': '4px',
        '2': '8px',
        '3': '12px',
        '4': '16px',
        '5': '20px',
        '6': '24px',
        '7': '28px',
        '8': '32px',
        '9': '36px',
        '10': '40px',
        '11': '44px',
        '12': '48px',
        '14': '56px',
        '16': '64px',
        '20': '80px',
        '24': '96px',
        '28': '112px',
        '32': '128px',
        '36': '144px',
        '40': '160px',
        '44': '176px',
        '48': '192px',
        '52': '208px',
        '56': '224px',
        '60': '240px',
        '64': '256px',
        '72': '288px',
        '80': '320px',
        '96': '384px',
      },
      borderRadius: {
        'sm': '8px',
        'md': '12px',
        'lg': '16px',
      },
      boxShadow: {
        'sm': '0 1px 2px var(--shadow-color)',
        'md': '0 4px 6px var(--shadow-color)',
        'lg': '0 10px 15px var(--shadow-color)',
      boxShadow: {\n        \'sm\': \'0 1px 2px var(--shadow-color)\',\n        \'md\': \'0 4px 6px var(--shadow-color)\',\n        \'lg\': \'0 10px 15px var(--shadow-color)\',\n        \'xl\': \'0 20px 25px var(--shadow-color)\',\n      },\n      colors: {\n        // Primary and accent colors\n        primary: \'var(--primary-color)\',\n        accent: \'var(--accent-color)\',\n\n        // Backgrounds\n        bg: \'var(--bg-color)\',\n        \'secondary-bg\': \'var(--secondary-bg)\',\n        \'tertiary-bg\': \'var(--tertiary-bg)\',\n        \n        // Text colors\n        text: \'var(--text-color)\',\n        \'text-light\': \'var(--text-color-light)\',\n        \'text-dark\': \'var(--text-color-dark)\',\n\n        // Borders and shadows\n        border: \'var(--border-color)\',\n        shadow: \'var(--shadow-color)\',\n\n        // Button colors\n        \'btn-primary-bg\': \'var(--button-primary-bg)\',\n        \'btn-primary-text\': \'var(--button-primary-text)\',\n        \'btn-primary-hover-bg\': \'var(--button-primary-hover-bg)\',\n        \'btn-secondary-bg\': \'var(--button-secondary-bg)\',\n        \'btn-secondary-text\': \'var(--button-secondary-text)\',\n        \'btn-secondary-border\': \'var(--button-secondary-border)\',\n        \'btn-secondary-hover-bg\': \'var(--button-secondary-hover-bg)\',\n\n        // Additional colors for task urgency and effort levels\n        red: {\n          100: \'var(--red-100)\',\n          200: \'var(--red-200)\',\n          300: \'var(--red-300)\',\n          400: \'var(--red-400)\',\n          500: \'var(--red-500)\',\n          600: \'var(--red-600)\',\n          700: \'var(--red-700)\',\n          800: \'var(--red-800)\',\n          900: \'var(--red-900)\',\n        },\n        yellow: {\n          100: \'var(--yellow-100)\',\n          200: \'var(--yellow-200)\',\n          300: \'var(--yellow-300)\',\n          400: \'var(--yellow-400)\',\n          500: \'var(--yellow-500)\',\n          600: \'var(--yellow-600)\',\n          700: \'var(--yellow-700)\',\n          800: \'var(--yellow-800)\',\n          900: \'var(--yellow-900)\',\n        },\n        green: {\n          100: \'var(--green-100)\',\n          200: \'var(--green-200)\',\n          300: \'var(--green-300)\',\n          400: \'var(--green-400)\',\n          500: \'var(--green-500)\',\n          600: \'var(--green-600)\',\n          700: \'var(--green-700)\',\n          800: \'var(--green-800)\',\n          900: \'var(--green-900)\',\n        },\n        blue: {\n          100: \'var(--blue-100)\',\n          200: \'var(--blue-200)\',\n          300: \'var(--blue-300)\',\n          400: \'var(--blue-400)\',\n          500: \'var(--blue-500)\',\n          600: \'var(--blue-600)\',\n          700: \'var(--blue-700)\',\
          800: \'var(--blue-800)\',\n          900: \'var(--blue-900)\',\n        },\n      },
    },
  },
  plugins: [],
}
