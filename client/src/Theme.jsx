import React, { createContext, useContext, useLayoutEffect, useState } from "react";

const ThemeContext = createContext(null);
const storageKey = "breakcheck.theme";

function savedTheme() {
  try {
    const value = localStorage.getItem(storageKey);
    if (value === "dark" || value === "light") return value;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return "system";
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(savedTheme);

  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    function applyTheme() {
      const preferred = system.matches ? "dark" : "light";
      document.documentElement.dataset.theme = theme === "system" ? preferred : theme;
    }
    applyTheme();
    if (theme !== "system") return;
    system.addEventListener("change", applyTheme);
    return () => system.removeEventListener("change", applyTheme);
  }, [theme]);

  function chooseTheme(value) {
    setTheme(value);
    try {
      if (value === "system") localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, value);
    } catch {
      // The choice still applies for this session.
    }
  }

  return (
    <ThemeContext.Provider value={{ theme, chooseTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function ThemePicker() {
  const { theme, chooseTheme } = useContext(ThemeContext);
  return (
    <label className="theme-picker">
      Theme
      <select value={theme} onChange={(event) => chooseTheme(event.target.value)}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
