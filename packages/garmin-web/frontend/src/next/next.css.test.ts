/**
 * @vitest-environment node
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Keeps the new look in one place (#1894): colours, type sizes and spacing are
 * written in next.css, and the pages only name its classes.
 */

const NEXT_DIR = fileURLToPath(new URL(".", import.meta.url));
const CSS = readFileSync(join(NEXT_DIR, "next.css"), "utf8");

function sources(dir: string): { path: string; text: string }[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.tsx?$/.test(path) && !path.includes(".test."))
    .map((path) => ({ path, text: readFileSync(join(dir, path), "utf8") }));
}

describe("next.css", () => {
  it("test_next_styles_only_in_next_css", () => {
    const banned: [string, RegExp][] = [
      ["a colour", /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/i],
      ["an inline style", /\bstyle=/],
      ["a presentation attribute", /\b(?:fill|stroke|fontSize|fontWeight|fontFamily|strokeWidth)=/],
    ];
    const offenders = sources(NEXT_DIR).flatMap(({ path, text }) =>
      banned.flatMap(([what, pattern]) =>
        pattern.test(text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""))
          ? [`${path}: ${what}`]
          : [],
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("test_next_class_names_are_all_defined", () => {
    const defined = new Set(
      [...CSS.matchAll(/\.(nx(?:-[a-z]+)*)/g)].map((match) => match[1]),
    );
    const unknown = sources(NEXT_DIR).flatMap(({ path, text }) =>
      [...text.matchAll(/className=(?:"([^"]*)"|\{([^}]*)\})/g)]
        .flatMap((match) =>
          match[1] != null
            ? match[1].split(/\s+/)
            : [...match[2].matchAll(/nx(?:-[a-z]+)*/g)].map(([name]) => name),
        )
        .filter((name) => !defined.has(name))
        .map((name) => `${path}: ${name}`),
    );
    expect(unknown).toEqual([]);
  });

  it("test_next_hides_what_is_below_the_first_waiting_line", () => {
    const rule = /([^{}]*)\{\s*display: none;\s*\}/g;
    const hidden = [...CSS.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(rule)]
      .flatMap((match) => match[1].split(",").map((part) => part.trim()));
    expect(hidden).toContain('.nx-arriving .nx-wait[role="status"] ~ *');
    expect(hidden).toContain('.nx-arriving :has(.nx-wait[role="status"]) ~ *');
    // The line it looks for is the one the pages show.
    const parts = readFileSync(join(NEXT_DIR, "parts.tsx"), "utf8");
    expect(parts).toContain('<p role="status" className="nx-wait">');
  });

  it("test_next_text_colours_are_readable_on_white", () => {
    const luminance = (name: string) => {
      const hex = new RegExp(`--nx-${name}: #([0-9a-f]{6});`).exec(CSS)?.[1];
      if (hex == null) {
        throw new Error(`--nx-${name} not found`);
      }
      const [r, g, b] = [0, 2, 4].map((at) => {
        const c = parseInt(hex.slice(at, at + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const name of ["ink", "muted", "run", "out"]) {
      expect(1.05 / (luminance(name) + 0.05), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
