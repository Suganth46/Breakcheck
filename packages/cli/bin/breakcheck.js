#!/usr/bin/env node
import { run } from '../src/run.js';

try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  console.error(`BreakCheck: ${error.message.replace(/[\r\n]+/g, ' ')}`);
  process.exitCode = 2;
}
