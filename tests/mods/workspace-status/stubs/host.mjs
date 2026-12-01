// The items mod's recording host, with what the status bar asks for besides: spaces and keys.
export * from "../../items/stubs/host.mjs";
import { host } from "../../items/stubs/host.mjs";

export const spaces = () => host.spaces ?? [];
export const keys = () => host.keys ?? [];
