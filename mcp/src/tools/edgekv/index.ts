import type { ToolDefinition } from "../types.js";
import type { McpConfig } from "../../config.js";

import { Status } from "./status.js";
import { Namespaces } from "./namespaces.js";
import { Items } from "./items.js";
import { Tokens } from "./tokens.js";
import { Groups } from "./groups.js";

export function makeEdgeKVTools(config: McpConfig): ToolDefinition[] {
  return [
    ...Status.all(config),
    ...Namespaces.all(config),
    ...Items.all(config),
    ...Tokens.all(config),
    ...Groups.all(config),
  ];
}
