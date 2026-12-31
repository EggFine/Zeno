import { expect, test } from "bun:test";
import { heartbeatBody, telemetryUrl } from "../src/telemetry";

test("telemetry is off until config.toml names an address, and every opt-out turns it off again", () => {
  const url = "https://stats.example.com/api/events/batch", on = { telemetry: { url } };
  expect(telemetryUrl({}, {})).toBeNull();
  expect(telemetryUrl({ telemetry: { enabled: true } }, {})).toBeNull();
  expect(telemetryUrl({ telemetry: { url: "http://stats.example.com" } }, {})).toBeNull();
  expect(telemetryUrl(on, {})).toBe(url);
  expect(telemetryUrl({ telemetry: { url, enabled: false } }, {})).toBeNull();
  expect(telemetryUrl(on, { ZENO_TELEMETRY: "0" })).toBeNull();
  expect(telemetryUrl(on, { ZENO_TELEMETRY: "off" })).toBeNull();
  expect(telemetryUrl(on, { DO_NOT_TRACK: "1" })).toBeNull();
});

test("the heartbeat is one NsMetry event with the build date, the OS family and the install id only", () => {
  const b = heartbeatBody("2026-11-26", "0b5f1c9e-3f0a-4a57-9d55-6c1f3a2b7e10", 1_795_000_000_000);
  expect(b.site).toBe("zeno");
  expect(b.events).toHaveLength(1);
  const [e] = b.events;
  expect(Object.keys(e!).sort()).toEqual(["app_version", "name", "ts", "ua", "url", "user_id"]);
  expect(e).toMatchObject({ name: "heartbeat", url: "/daemon", ts: 1_795_000_000, user_id: "0b5f1c9e-3f0a-4a57-9d55-6c1f3a2b7e10", app_version: "2026-11-26" });
  expect(e!.ua).toMatch(/^Zeno\/2026-11-26 \((macOS|Windows NT 10\.0|Linux|Other)\)$/);
});
