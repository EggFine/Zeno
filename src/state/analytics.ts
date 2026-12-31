// The app's optional NsMetry client. Off: ENDPOINT is empty, so no client is made and nothing leaves the device.
// With the address of an NsMetry instance of your own, only screen names and the app version are sent, with a random
// install id kept in Storage under "nsmetry.uid": no email, hub address, task, channel or message content.
import { signal } from "nsh";
import { createNsMetry } from "nsmetry";
import { CLIENT_VERSION } from "./version";

/** For example "https://nsmetry.<you>.workers.dev". */
const ENDPOINT: string = "";

export const nsmetry = ENDPOINT
  ? createNsMetry({
    endpoint: ENDPOINT,
    site: "zeno",
    persistUserId: true,
    // Release builds write the version into version.ts; a dev build reports "dev".
    appVersion: CLIENT_VERSION,
  })
  : null;

/** The page the signed-in app shows, as a path without ids ("/task", not "/task/T-1"); set by the chat view. */
export const chatScreen = signal<string | null>(null);
