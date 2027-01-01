import { afterEach, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { P, loadConfig, signature } from "../src/core";
import { fillOwnerLogin, githubStarved, withOwnerLogin } from "../src/github";

afterEach(() => { mock.restore(); setSystemTime(); });

test("a machine without gh is not starved: the tick keeps picking up work", async () => {
  spyOn(Bun, "which").mockReturnValue(null);
  spyOn(Bun, "spawn").mockImplementation(() => { throw new Error('Executable not found in $PATH: "gh"'); });
  expect(await githubStarved({} as never)).toEqual({ starved: false, note: "" });
});

test("the owner's GitHub account is filled in from gh where the config still has the template's, so Zeno's line names them", async () => {
  mkdirSync(P("journal"), { recursive: true });
  const template = readFileSync(join(import.meta.dir, "../templates/config.toml"), "utf8");
  const config = (toml?: string) => { if (toml !== undefined) writeFileSync(P("config.toml"), toml); return readFileSync(P("config.toml"), "utf8"); };
  const line = () => signature("lead", loadConfig(), "claude-opus-5-6", false);
  let asked = 0, hour = 0;
  const fill = async (login: string) => { // each an hour after the last
    setSystemTime(new Date(Date.UTC(2027, 0, 1, hour++)));
    await fillOwnerLogin(loadConfig(), "mac", async () => { asked++; if (!login) throw new Error("gh is not signed in"); return login; });
  };
  config(template);
  for (const nobody of ["", "zeno[bot]", "Not Found"]) { await fill(nobody); expect(config()).toBe(template); }
  // not again within the hour
  await fillOwnerLogin(loadConfig(), "mac", async () => { asked++; return "octocat"; });
  expect([asked, config()]).toEqual([3, template]);
  await fill("octocat");
  // the one value, and nothing else in the file
  expect(config()).toBe(template.replace('"your-github"', '"octocat"'));
  expect(line()).toContain("@octocat");
  // the same words elsewhere are not the setting
  const elsewhere = `[a]\ngithub = "your-github"\n[owner] # you\r\nname = "[x]"\r\ngithub="your-github" # me\r\n[b]\ngithub = "your-github"\n`;
  expect(withOwnerLogin(elsewhere, "octocat")).toBe(elsewhere.replace('github="your-github"', 'github="octocat"'));
  const none = `[owner]\nname = "x"\n[b]\ngithub = "your-github"\n`;
  expect(withOwnerLogin(none, "octocat")).toBe(none);
  await fill("someone-else");
  expect([asked, loadConfig().owner.github]).toEqual([4, "octocat"]);
  // what the owner wrote stays: another account, none at all, or the line left out
  for (const own of ['github = "@me"', 'github = ""', ""]) {
    config(`[owner]\n${own}\nlanguage = "en"\n`);
    await fill("octocat");
    expect([asked, config()]).toEqual([4, `[owner]\n${own}\nlanguage = "en"\n`]);
  }
});
