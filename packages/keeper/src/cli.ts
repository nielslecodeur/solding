// Usage (from packages/keeper):
//   npx tsx src/cli.ts tick   [--until 2026-12-06T17:00Z] [--only <regex>] [--create-only]
//   npx tsx src/cli.ts plan   [--until ...] [--only ...]        dry run: what tick would do, no tx, no file writes
//   npx tsx src/cli.ts status                                   registry + on-chain state
//   npx tsx src/cli.ts markets-md                               markdown table of created markets (docs/KEEPER.md)
//   npx tsx src/cli.ts test-market --start 2026-12-05T16:00Z [--hours 1] [--seed 20]   small TEST- market (self-test)
// env: RPC_URL (or ~/.config/solding/rpc-url.txt), SOLDING_KEY_DIR, SOLDING_KEEPER_DATA

import { parseArgs } from "node:util";
import { createTestMarket, marketsMarkdown, status, tick } from "./tick.ts";
import { log } from "./util.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    until: { type: "string" },
    only: { type: "string" },
    "create-only": { type: "boolean" },
    start: { type: "string" },
    hours: { type: "string" },
    seed: { type: "string" },
  },
});

function parseTime(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) throw new Error(`cannot parse time "${s}"`);
  return Math.floor(ms / 1000);
}

const cmd = positionals[0];
const opts = {
  until: parseTime(values.until),
  only: values.only ? new RegExp(values.only) : undefined,
  createOnly: values["create-only"] ?? false,
};

try {
  if (cmd === "tick") process.exitCode = await tick({ ...opts, dryRun: false });
  else if (cmd === "plan") process.exitCode = await tick({ ...opts, dryRun: true });
  else if (cmd === "status") process.exitCode = await status();
  else if (cmd === "markets-md") console.log(marketsMarkdown());
  else if (cmd === "test-market")
    process.exitCode = await createTestMarket(parseTime(values.start)!, Number(values.hours ?? 1), Number(values.seed ?? 20));
  else {
    console.error("usage: tsx src/cli.ts <tick|plan|status> [--until ISO] [--only REGEX] [--create-only]");
    process.exitCode = 2;
  }
} catch (e) {
  log(`FATAL ${(e as Error).stack ?? e}`);
  process.exitCode = 1;
}
