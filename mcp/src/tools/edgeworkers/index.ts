import type { ToolDefinition } from "../types.js";
import type { McpConfig } from "../../config.js";

import { Ids } from "./ids.js";
import { Versions } from "./versions.js";
import { Activations } from "./activations.js";
import { Deactivations } from "./deactivations.js";
import { Properties } from "./properties.js";
import { Groups } from "./groups.js";
import { Contracts } from "./contracts.js";
import { ResourceTiers } from "./resourceTiers.js";
import { Limits } from "./limits.js";
import { Reports } from "./reports.js";
import { Logging } from "./logging.js";
import { SecureToken } from "./secureToken.js";
import { Validations } from "./validations.js";
import { Revisions } from "./revisions.js";

export function makeEdgeworkersTools(config: McpConfig): ToolDefinition[] {
  return [
    ...Ids.all(config),
    ...Versions.all(config),
    ...Activations.all(config),
    ...Deactivations.all(config),
    ...Properties.all(config),
    ...Groups.all(config),
    ...Contracts.all(config),
    ...ResourceTiers.all(config),
    ...Limits.all(config),
    ...Reports.all(config),
    ...Logging.all(config),
    ...SecureToken.all(config),
    ...Validations.all(config),
    ...Revisions.all(config),
  ];
}
