#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { reportSummary, run } from './hush.js';
try {
  if (!process.argv[2]) throw Error('Usage: node cli.js recipe.json [output-directory]');
  const source=await readFile(process.argv[2],'utf8');
  const recipe=JSON.parse(source.replace(/^\uFEFF/,''));
  const result=await run(recipe,{output:process.argv[3]});
  console.log(`${result.status}: ${result.name}`);
  console.error(reportSummary(result, process.argv[3]));
  process.exitCode=result.status === 'passed' ? 0 : result.status === 'failed' ? 1 : 2;
} catch (e) { console.error(e.message); process.exitCode=2; }
