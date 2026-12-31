import { expect, test } from "nsh/test";
import { agentDisplayName, avatarOf } from "../src/state/avatars";
import { ROLES } from "../src/state/roles";

test("every built-in member has an avatar, under its id and its former names", () => {
  for (const id of Object.keys(ROLES).filter((x) => x !== "medic")) expect(avatarOf(id)).not.toBeNull();
  expect(avatarOf("Zhenyuan@studio")).toBe(avatarOf("planner"));
  expect(avatarOf("Bai Ze@studio")).toBe(avatarOf("whitehat"));
  expect(avatarOf("medic@host")).toBeNull();
});

test("members are called what they do; old messages too; a name the owner gave wins", () => {
  expect([agentDisplayName("Tripitaka@host", true), agentDisplayName("lead@host", false), agentDisplayName("medic@h", true)]).toEqual(["负责人", "Lead", "自动修复"]);
  expect(agentDisplayName("Argus@h", true, { reviewer: "小审" })).toBe("小审");
  expect(agentDisplayName("data@h", true)).toBe("data");
});
