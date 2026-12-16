import { appendFileSync } from 'node:fs';
import { qualificationShards } from '../workspaces/core/packages/node/distribution/src/candidate/qualification-shards.ts';
import { CONTAINER_FREE_SHARDS } from '../workspaces/core/packages/node/distribution/src/constants.ts';

const coverage = process.argv[2];
const output = process.env.GITHUB_OUTPUT;
if (!output || (coverage !== 'release' && coverage !== 'compute' && coverage !== 'full')) {
  throw new Error('Select release, compute or full coverage and set GITHUB_OUTPUT.');
}

const include = qualificationShards(coverage).map((shard) => ({
  shard,
  needs_container: !CONTAINER_FREE_SHARDS.has(shard),
}));
appendFileSync(output, `qualification=--ci-${coverage}\nshard_matrix=${JSON.stringify({ include })}\n`);
