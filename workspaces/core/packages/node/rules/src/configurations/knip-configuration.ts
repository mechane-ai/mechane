import { FileRole, Lane, PackageKind } from '@mechane/rule-shapes';
import { Option, Record } from 'effect';
import { posix } from 'node:path';
import { ConfigurationPath, Syntax } from '../constants.ts';
import { CONTRACTS } from '../contracts.ts';
import { FILE_ROLES } from '../file-roles.ts';
import type { GeneratedFile, WorkspaceMember } from '../types.ts';
import { configurationText } from './configuration-text.ts';
import type { ConfigurationNote } from './types.ts';

/** The kinds whose member holds programs, each of whose `main.ts` files below `src` is an entry. */
const PROGRAM_KINDS: ReadonlySet<PackageKind> = new Set([
  PackageKind.App,
  PackageKind.Program,
  PackageKind.LibraryProgram,
  PackageKind.Scenarios,
]);

/** A member's own source folder, which holds a program's `main.ts`. */
const SOURCE_FOLDER = 'src';

/** A member's folder of generators, whose every `main.ts` is an entry. */
const SCRIPTS_FOLDER = 'scripts';

/** Each program's `main.ts` below a source root, a production file. */
const PROGRAM_ENTRIES = '**/main.ts!';

/** Each generator's `main.ts`, one folder below the generators' root, a production file. */
const GENERATOR_ENTRIES = '*/main.ts!';

const DISTRIBUTION_PACKAGE = '@mechane/distribution';
const TEST_FOLDER = 'testing';

/** Every TypeScript file below a source root, each a production file. */
const PROJECT_FILES = '**/*.{ts,tsx}!';

const ELEMENTS_PACKAGE = '@mechane-ai/elements';
const VITE_CONFIGURATION = 'vite.config.ts';

/** Development-only build files whose imports still need real dependency consumers. */
const BUILD_FILES: ReadonlySet<string> = new Set(FILE_ROLES[FileRole.BrowserBuildConfiguration]);

/** A member's entries and project files, as knip's workspace takes them. */
type MemberWorkspace = Readonly<Record<string, ReadonlyArray<string> | boolean>>;

type KnipConfigurationInput = { readonly members: ReadonlyArray<WorkspaceMember> };

type MemberWorkspaceInput = { readonly member: WorkspaceMember };

/**
 * `knip.jsonc`: knip's settings, the root's named license assets, and one workspace for each member. Each member takes
 * its entries from its kind and its project from its source roots, all of them production files.
 */
export function knipConfiguration({ members }: KnipConfigurationInput): GeneratedFile {
  const { assetEntries, knip, knipNotes, kindNotes } = CONTRACTS['code-export-consumers'].values;
  const packages = members.filter(({ folder }) => folder !== '');

  const workspaceEntry: (member: WorkspaceMember) => readonly [string, MemberWorkspace] = (member) => [
    member.folder,
    memberWorkspace({ member }),
  ];

  const workspaces = { '.': { entry: assetEntries }, ...Record.fromEntries(packages.map(workspaceEntry)) };
  const notesByKind: ReadonlyMap<string, ReadonlyArray<string>> = new Map(Record.toEntries(kindNotes));

  const kindNote: (member: WorkspaceMember) => ReadonlyArray<ConfigurationNote> = ({ folder, entry }) =>
    Option.toArray(Option.fromNullishOr(notesByKind.get(entry.kind))).map((lines) => ({
      path: ['workspaces', folder],
      lines,
    }));

  const notes = [...knipNotes, ...packages.flatMap(kindNote)];
  const value = { $schema: './node_modules/knip/schema-jsonc.json', ...knip, workspaces };

  return { path: ConfigurationPath.Knip, text: configurationText({ value, notes, expanded: [], syntax: Syntax.Json }) };
}

/** A member's workspace: each program's `main.ts` and each generator's, and every file of its roots. */
function memberWorkspace({ member }: MemberWorkspaceInput): MemberWorkspace {
  if (member.entry.lane === Lane.Browser && member.entry.kind === PackageKind.App) {
    const buildFiles = member.roots
      .filter((root) => BUILD_FILES.has(root))
      .map((root) => posix.relative(member.folder, root))
      .filter((file) => file !== VITE_CONFIGURATION);

    return {
      includeEntryExports: false,
      entry: ['src/routes/**/*.tsx!', 'src/auth/main.ts!', '.storybook/*.{ts,tsx}', 'src/stories/**/*.stories.tsx'],
      project: ['src/**/*.{ts,tsx,mdx}!', ...buildFiles],
    };
  }

  // Vite's library source mapping merges public entries; the manifest already declares their actual sources.
  if (member.name === ELEMENTS_PACKAGE) {
    return {
      includeEntryExports: false,
      vite: false,
      entry: [
        VITE_CONFIGURATION,
        '.storybook/*.{ts,tsx}',
        'packages/**/*.stories.tsx',
        'src/stories/**/*.stories.tsx',
        'bin/mechane-elements-catalog.mjs!',
        'bin/mechane-elements-check.mjs!',
      ],
      project: ['packages/**/*.{ts,tsx,mdx}!', 'recipes/*.tsx', 'src/stories/**/*.tsx', 'scripts/*.mts'],
    };
  }

  if (member.name === DISTRIBUTION_PACKAGE) {
    return {
      entry: [
        'src/**/main.ts!',
        'src/build/build-worker.ts!',
        'src/build/append-guest-notices.ts!',
        'testing/shipped-formats.ts',
      ],
      project: ['src/**/*.ts!', 'testing/**/*.ts'],
    };
  }

  if (member.hasStories) {
    return { entry: ['src/**/*.stories.tsx'], project: ['src/**/*.{ts,tsx}!'] };
  }

  const roots = member.roots.map((root) => posix.relative(member.folder, root));

  const isProgramSource: (root: string) => boolean = (root) =>
    root === SOURCE_FOLDER && PROGRAM_KINDS.has(member.entry.kind);

  const mains = roots.filter(isProgramSource).map((root) => posix.join(root, PROGRAM_ENTRIES));
  const generators = roots.filter((root) => root === SCRIPTS_FOLDER).map((root) => posix.join(root, GENERATOR_ENTRIES));
  const entry = [...mains, ...generators];

  const project = roots.map((root) => {
    if (root === TEST_FOLDER) {
      return 'testing/**/*.ts';
    }

    return posix.join(root, PROJECT_FILES);
  });

  if (roots.includes(TEST_FOLDER)) {
    entry.push('testing/*.ts');
  }

  if (entry.length === 0) {
    return { project };
  }

  return { entry, project };
}
