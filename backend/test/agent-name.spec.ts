import { expect, test } from "bun:test";
import { agentDisplayName } from "../../src/state/avatars";
test("member names follow the client language", () => {
  expect([agentDisplayName("Tripitaka@host", true), agentDisplayName("Tripitaka@host", false)]).toEqual(["负责人", "Lead"]);
  expect([agentDisplayName("Argus@h", false), agentDisplayName("reviewer", true)]).toEqual(["Reviewer", "评审"]);
  expect([agentDisplayName("hub@h", true), agentDisplayName("hub@h", false)]).toEqual(["助手", "Assistant"]);
  expect(agentDisplayName("unknown@h", true)).toBe("unknown");
});
