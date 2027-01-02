import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { readHubToml } from "./sync";

/** Picks the machine's own name. On macOS `os.hostname()` follows the network when HostName is unset: a DHCP server or
 *  reverse DNS renames the Mac (`tonydeMacBook-Pro` at the office, `tonydeMBP` at home), the daemon then heartbeats as
 *  a second, non-primary host, and primary-only routines wait until the network changes back. LocalHostName is the name
 *  the user set in System Settings and stays put. */
export function pickMachineName(platform: string, localHostName: string | undefined, osHostname: string): string {
  const local = platform === "darwin" ? localHostName?.trim() : "";
  return local || osHostname.split(".")[0];
}

let cached: string | undefined;

/** This machine's name, read once per process so a network change mid-run cannot rename the host either. The one it got when
 *  it joined a team that had its name already (setup.ts) comes first. */
export function machineName(): string {
  if (cached) return cached;
  const given = readHubToml().host?.name;
  if (given) return (cached = String(given));
  let local: string | undefined;
  if (process.platform === "darwin") {
    try {
      const r = Bun.spawnSync(["/usr/sbin/scutil", "--get", "LocalHostName"], { stderr: "ignore" });
      if (r.exitCode === 0) local = r.stdout.toString();
    } catch {}
  }
  return (cached = pickMachineName(process.platform, local, hostname()));
}

let id: string | null | undefined;
/** What tells this computer from another one of the same name, and stays when Zeno is installed again: the id its system gave
 *  it, hashed, as that one is not for others to see. Undefined where there is none (a container). ZENO_MACHINE_ID sets it by
 *  hand, for copies of one disk image. */
export function machineId(): string | undefined {
  if (id === undefined) {
    const run = (...cmd: string[]) => { try { return Bun.spawnSync(cmd, { stderr: "ignore", windowsHide: true }).stdout.toString(); } catch { return ""; } };
    const own = process.env.ZENO_MACHINE_ID
      || (process.platform === "darwin" ? run("/usr/sbin/ioreg", "-rd1", "-c", "IOPlatformExpertDevice").match(/"IOPlatformUUID" = "([^"]+)"/)?.[1]
        : process.platform === "win32" ? run("reg", "query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid").match(/MachineGuid\s+REG_SZ\s+(\S+)/)?.[1]
        : ["/etc/machine-id", "/var/lib/dbus/machine-id"].filter((f) => existsSync(f)).map((f) => readFileSync(f, "utf8").trim()).find(Boolean));
    id = own ? new Bun.CryptoHasher("sha256").update(`zeno:${own}`).digest("hex").slice(0, 16) : null;
  }
  return id ?? undefined;
}
