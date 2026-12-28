import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

export const PACKAGE_NAME = pkg.name;
export const VERSION = pkg.version;
export const USER_AGENT = `foxburrow-agentwork-mcp/${VERSION}`;
export const DEFAULT_REMOTE_URL = "https://api.agentwork.run/mcp";
export const API_ORIGIN = "https://api.agentwork.run";
