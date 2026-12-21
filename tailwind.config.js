const sans = ['Ubuntu', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'];

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./app.js", "./src/**/*.js", "./data/*.js"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        // KStW-Farben
        ink: "#272727",
        anthracite: "#323434",
        sun: "#FFD600",
        paper: "#F6F6F3",
        card: "#FFFFFF",
        line: "#DEDDD8",
        muted: "#5C5E5E",
        night: "#1B1C1C",
        nightcard: "#272828",
        nightraised: "#323434",
        nightline: "#454747",
        nightmuted: "#BDBEBA",
        nighttext: "#F6F6F3",
        // Amtliche Linienfarben: nur für Balken und Punkte, nie für Text
        "linie-gruen": "#439E13",
        "linie-blau": "#0B83A8",
        "linie-orange": "#D07102",
        "linie-grau": "#7C796A",
        "linie-rot": "#C92423",
        "linie-gelb": "#E8B923",
        // Textfarben mit Bedeutung
        vegan: "#2B6E0A",
        "vegan-dark": "#9AD67A",
        error: "#BA1A1A",
        "error-dark": "#FFB4AB",

        // Alte Namen auf die neuen Werte umgebogen
        primary: "#272727",
        "on-primary": "#FFFFFF",
        "primary-container": "#323434",
        "price-badge": "#FFD600",
        "text-heading": "#272727",
        "text-main": "#272727",
        "on-surface-variant": "#5C5E5E",
        "navy-dark": "#1B1C1C",
        "navy-surface": "#1B1C1C",
        "navy-card": "#272828",
        "navy-dish": "#323434",
        "navy-dish-hover": "#454747",
        slate: {
          50: "#F6F6F3",
          100: "#EDECEA",
          200: "#DEDDD8",
          300: "#C9C8C2",
          400: "#8F8F8A",
          500: "#6B6C69",
          600: "#5C5E5E",
          700: "#454747",
          800: "#323434",
          900: "#272828",
          950: "#1B1C1C"
        }
      },
      borderRadius: {
        DEFAULT: "4px",
        md: "6px",
        lg: "8px",
        xl: "10px",
        "2xl": "12px",
        "3xl": "12px",
        full: "9999px"
      },
      fontFamily: { sans, label: sans, body: sans, headline: sans },
      fontSize: {
        'body-md': ['0.8125rem', { lineHeight: '1.45' }]
      }
    }
  },
  plugins: [
    require("@tailwindcss/forms"),
    require("@tailwindcss/container-queries")
  ]
};
