#!/usr/bin/env node
// Entry point of the `aon` command. All logic lives in index.ts so it can be tested in-process.
import { main } from "./index.ts";

process.exitCode = await main(process.argv.slice(2));
