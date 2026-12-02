import { describe, expect, it } from "vitest";
import { getClientThemeStyleVariables, getThemeStyleVariables } from "./index";

function luminance(hex: string): number {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  const channels = [1, 3, 5].map(offset => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}
function contrast(first: string, second: string): number {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + .05) / (values[1] + .05);
}

describe("palette client: contratto pubblico del tema", () => {
  it("usa gli stessi default PizzaOS per palette assente e null", () => {
    const defaults = getClientThemeStyleVariables();
    expect(getClientThemeStyleVariables(null)).toEqual(defaults);
    expect(defaults["--pizzaos-color-primary"]).toBe("#B74424");
    expect(defaults["--pizzaos-color-secondary"]).toBe("#0A384F");
    for (const [key, value] of Object.entries(getThemeStyleVariables("client"))) {
      expect(defaults[key as keyof typeof defaults], key).toBe(value);
    }
  });

  it.each(["#FFFFFF", "#FFFF00", "#000000", "#B74424", "#00ffab", "#778899", "#757575"])("deriva testi e focus leggibili da %s", color => {
    const theme = getClientThemeStyleVariables({ primary: color, secondary: color });
    for (const role of ["primary", "secondary"] as const) {
      expect(theme[`--pizzaos-color-${role}`].toUpperCase()).toBe(color.toUpperCase());
      const foreground = theme[`--pizzaos-color-${role}-foreground`];
      expect(["#FFFFFF", "#000000"]).toContain(foreground.toUpperCase());
      expect(contrast(color, foreground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme[`--pizzaos-color-${role}-hover`], foreground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme[`--pizzaos-color-${role}-text`], "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
      expect(theme[`--pizzaos-color-${role}-soft`]).toBeTruthy();
      expect(theme[`--pizzaos-color-${role}-rgb`]).toBe([1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16)).join(", "));
    }
    expect(contrast(theme["--pizzaos-color-focus"], "#FFFFFF")).toBeGreaterThanOrEqual(3);
  });

  it("mantiene semantica, admin e temi globali indipendenti dalle chiamate", () => {
    const admin = structuredClone(getThemeStyleVariables("admin"));
    const original = structuredClone(getClientThemeStyleVariables());
    const first = getClientThemeStyleVariables({ primary: "#112233", secondary: "#abcdef" });
    const other = getClientThemeStyleVariables({ primary: "#aabbcc", secondary: "#123456" });
    expect(first["--pizzaos-color-primary"]).toBe("#112233");
    expect(other["--pizzaos-color-primary"]).toBe("#aabbcc");
    for (const [key, value] of Object.entries(original)) {
      if (/--pizzaos-color-(critical|success|warning)(-|$)/.test(key)) expect(first[key as keyof typeof first]).toBe(value);
    }
    expect(getThemeStyleVariables("admin")).toEqual(admin);
    expect(getClientThemeStyleVariables()).toEqual(original);
  });
});
