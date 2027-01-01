/** The app's pages take their corners and type from `src/ui/tokens.ts`: a number written into a page is how twenty of each came to be. */
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../..");
/** Where the steps themselves are written, and the component gallery, which is not part of the app. */
const OWN = new Set(["src/ui/tokens.ts", "src/ui/theme.ts", "src/ui/glass.ts", "src/ui/demo.ts", "src/ui/preview.tsx"]);
const pages = ["App.tsx", ...readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" }).map((f) => `src/${f.replaceAll("\\", "/")}`).filter((f) => /\.tsx?$/.test(f) && !OWN.has(f))];

/** `file:line: code` of each line a pattern finds; the first group, where there is one, is a number from which on it counts. */
const found = (pattern: RegExp, except: RegExp, from = 0) =>
  pages.flatMap((file) => readFileSync(join(root, file), "utf8").split("\n").flatMap((line, i) => {
    if (except.test(line)) return [];
    return [...line.matchAll(pattern)].some((m) => Number(m[1]) >= from) ? [`${file}:${i + 1}: ${line.trim().slice(0, 140)}`] : [];
  }));

test("type comes in the sizes of textSize", () => {
  // the headings and code inside what people wrote are its own scale
  expect(found(/fontSize: (?:[^,}]*\? )?(\d+(?:\.\d+)?)/g, /heading\d|^\s*code:/)).toEqual([]);
});

test("corners come from the ladder", () => {
  // up to 4: the ends of a thin bar or a dot
  expect(found(/(?<!\/\/.*)border(?:Top|Bottom)?(?:Left|Right)?Radius: (?:[^,}]*\? )?(\d+(?:\.\d+)?)/g, /^\s*(?:\*|\/\/)|readerWide\(\)|icon\(\)/, 4.5)).toEqual([]);
});
