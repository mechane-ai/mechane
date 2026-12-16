import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const compareCore = process.argv[2] === 'true';
if (!compareCore && process.argv[2] !== 'false') process.exit(1);
const documents = readFileSync(0, 'utf8').trimEnd().split('\n');
if (documents.length !== (compareCore ? 6 : 4)) process.exit(1);

// Parsed TOML arrives in pairs of tool declarations and locks, optionally followed by the product tasks.
function read() {
  const source = documents.shift();
  if (!source) process.exit(1);
  return JSON.parse(source, (_, value) => {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) process.exit(1);
    return value;
  });
}

/** @param {unknown} value */
function templated(value) {
  return /\{[{%#]/.test(JSON.stringify(value));
}

/**
 * @param {unknown} task
 * @param {string[]} keys
 */
function plainTask(task, keys) {
  return (
    typeof task === 'object' &&
    task !== null &&
    !Array.isArray(task) &&
    Object.keys(task).every((key) => keys.includes(key))
  );
}

function inputs() {
  const config = read();
  const lock = read();
  if (templated(config) || templated(lock)) process.exit(1);
  if (typeof config.tasks !== 'object' || Array.isArray(config.tasks)) process.exit(1);
  for (const [name, task] of Object.entries(config.tasks)) {
    if (name.startsWith('infrastructure:') || !plainTask(task, ['description', 'depends', 'run'])) process.exit(1);
  }
  delete config.tasks;

  // Only matching ordinary pins can change independently. Keep tool additions, options and shared settings.
  const infrastructure = new Map();
  for (const [name, pin] of Object.entries(config.tools)) {
    if (typeof pin !== 'string' || !/^\d+\.\d+\.\d+$/.test(pin)) continue;
    const entries = lock.tools[name];
    if (!Array.isArray(entries) || entries.length !== 1 || entries[0].version !== pin) process.exit(1);
    if (name === 'go' || name === 'opentofu') infrastructure.set(name, entries[0]);
    config.tools[name] = null;
    lock.tools[name] = null;
  }
  if (infrastructure.size !== 2) process.exit(1);

  const core = compareCore ? read() : undefined;
  if (compareCore) {
    if (typeof core.tasks !== 'object' || Array.isArray(core.tasks)) process.exit(1);
    for (const [name, task] of Object.entries(core.tasks)) {
      if (
        /^(?:checks?|lint|smoke)(?::[a-z0-9-]+)*$/.test(name) &&
        plainTask(task, ['description', 'depends', 'wait_for', 'run']) &&
        !templated(task)
      ) {
        delete core.tasks[name];
      }
    }
  }
  return { shared: { config, lock, core }, infrastructure };
}

const before = inputs();
const after = inputs();
if (!isDeepStrictEqual(before.shared, after.shared)) process.exit(1);
const changed = [...before.infrastructure].filter(
  ([name, entry]) => !isDeepStrictEqual(entry, after.infrastructure.get(name)),
);
console.log(changed.map(([name]) => name).join(' ') || 'none');
