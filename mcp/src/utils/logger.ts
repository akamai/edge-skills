import pino, { type DestinationStream } from "pino";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { LoggingLevel } from "@modelcontextprotocol/sdk/types.js";

/**
 * Maps pino numeric severity levels to MCP syslog levels.
 * trace/debug both map to MCP 'debug'; fatal maps to 'critical'.
 */
const PINO_TO_MCP: Readonly<Record<number, LoggingLevel>> = {
  10: "debug",
  20: "debug",
  30: "info",
  40: "warning",
  50: "error",
  60: "critical",
};

function toMcpLevel(pinoLevel: number): LoggingLevel {
  return PINO_TO_MCP[pinoLevel] ?? "info";
}

interface PinoRecord {
  level: number;
  time: number;
  msg: string;
  name?: string;
  [key: string]: unknown;
}

/**
 * Custom pino destination that:
 * 1. Always writes the raw JSON line to stderr (safe for stdio transport, useful for local dev).
 * 2. After setup(), forwards each record to the MCP client via sendLoggingMessage.
 *    The MCP SDK filters records against the client-requested log level automatically.
 */
class McpDestination implements DestinationStream {
  private server: McpServer | null = null;

  setup(server: McpServer): void {
    this.server = server;
  }

  write(msg: string): void {
    // stderr is safe on stdio transport — stdout is the MCP wire
    process.stderr.write(msg);

    if (this.server === null) return;

    let record: PinoRecord;
    try {
      record = JSON.parse(msg) as PinoRecord;
    } catch {
      // Malformed record; skip MCP forwarding
      return;
    }

    void this.server.sendLoggingMessage({
      level: toMcpLevel(record.level),
      logger: record.name ?? "mcp",
      data: record,
    });
  }
}

const dest = new McpDestination();

/**
 * Root pino logger.
 * Level is 'trace' (lowest) — the MCP SDK enforces the client-requested level
 * in sendLoggingMessage, so pino itself never needs to filter.
 * No root 'name' — child loggers set their own names to avoid duplicate-key JSON.
 */
export const logger = pino({ level: "trace" }, dest);

/**
 * Wire the logger to an McpServer instance.
 * Must be called once in main() before any tool invocations.
 * Log records emitted before this call are still written to stderr.
 */
export function setupLogger(server: McpServer): void {
  dest.setup(server);
}
