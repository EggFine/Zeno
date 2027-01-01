import { expect, test } from "nsh/test";
import { agentDisplayName } from "../src/state/avatars";

test("members are called what they do; old messages too; a name the owner gave wins", () => {
  expect([agentDisplayName("Tripitaka@host", true), agentDisplayName("lead@host", false), agentDisplayName("medic@h", true)]).toEqual(["负责人", "Lead", "自动修复"]);
  expect(agentDisplayName("Argus@h", true, { reviewer: "小审" })).toBe("小审");
  expect(agentDisplayName("data@h", true)).toBe("data");
});
