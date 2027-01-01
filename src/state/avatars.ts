import { memberLabel } from "./roles";

/** A sender's name on screen (roles.ts): what the member does, or the name the owner gave it. */
export const agentDisplayName = (from: string, zh: boolean, names: Record<string, string> = {}): string => memberLabel(from, zh, names);
