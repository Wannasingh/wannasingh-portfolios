// PF-21: colour themes. The class names match the blocks in globals.css.

export const THEMES = [
  { id: "ink", label: "Ink", swatch: ["#0a0a0a", "#ededed"] },
  { id: "paper", label: "Paper", swatch: ["#f6f4f1", "#2f2c29"] },
  { id: "blueprint", label: "Blueprint", swatch: ["#0e1d30", "#7cc4f8"] },
  { id: "terminal", label: "Terminal", swatch: ["#0b0f0b", "#5df25d"] },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "ink";

export function isThemeId(value: string): value is ThemeId {
  return THEMES.some((t) => t.id === value);
}
