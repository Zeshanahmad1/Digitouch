import { validateCliCommand } from "./cli-guard";
/** Thin wrapper so the route file has one import for the CLI allowlist. */
export const cliValidate = (vendor: unknown, command: unknown) => validateCliCommand(String(vendor ?? ""), command);
