import { readFileSync } from 'node:fs';

function main(): void {
  const origin = readFileSync(0, 'utf8');
  const destination = URL.parse(origin);

  if (destination === null) {
    throw new Error('Set MECHANE_ORIGIN to a valid installation origin');
  }

  if (destination.hostname === 'api.anthropic.com') {
    throw new Error('Set MECHANE_ORIGIN to the mechane service being compared');
  }
}

main();
