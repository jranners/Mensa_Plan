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
        "error-dark": "#FFB4AB"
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
      fontFamily: { sans }
    }
  },
  plugins: [
    require("@tailwindcss/forms"),
    require("@tailwindcss/container-queries")
  ]
};
