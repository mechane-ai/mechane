import * as stylex from '@stylexjs/stylex';
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { darkAvatarColors, darkChartColors, darkColors, darkShadows, darkSyntaxColors } from './constants.stylex.ts';
import { avatarColors, chartColors, colors, shadows, syntaxColors } from './tokens.stylex.ts';

const styles = stylex.create({
  root: { color: colors.ink },
  light: { colorScheme: 'light' },
  dark: { colorScheme: 'dark' },
});

const darkColorTheme = stylex.createTheme(colors, {
  canvas: darkColors.canvas,
  surface: darkColors.surface,
  ink: darkColors.ink,
  inkHover: darkColors.inkHover,
  inverse: darkColors.inverse,
  muted: darkColors.muted,
  faint: darkColors.faint,
  line: darkColors.line,
  focus: darkColors.focus,
  accent: darkColors.accent,
  accentSoft: darkColors.accentSoft,
  warning: darkColors.warning,
  warningSoft: darkColors.warningSoft,
  danger: darkColors.danger,
  dangerHover: darkColors.dangerHover,
  dangerSoft: darkColors.dangerSoft,
  overlay: darkColors.overlay,
});

const darkChartTheme = stylex.createTheme(chartColors, {
  series1: darkChartColors.series1,
  series2: darkChartColors.series2,
  series3: darkChartColors.series3,
  series4: darkChartColors.series4,
  series5: darkChartColors.series5,
  series6: darkChartColors.series6,
  negative: darkChartColors.negative,
  positive: darkChartColors.positive,
  missing: darkChartColors.missing,
});

const darkAvatarTheme = stylex.createTheme(avatarColors, {
  identity1: darkAvatarColors.identity1,
  identity2: darkAvatarColors.identity2,
  identity3: darkAvatarColors.identity3,
  identity4: darkAvatarColors.identity4,
  identity5: darkAvatarColors.identity5,
  identity6: darkAvatarColors.identity6,
  identity7: darkAvatarColors.identity7,
  identity8: darkAvatarColors.identity8,
  identity9: darkAvatarColors.identity9,
  identity10: darkAvatarColors.identity10,
  identity11: darkAvatarColors.identity11,
  identity12: darkAvatarColors.identity12,
  identity13: darkAvatarColors.identity13,
  identity14: darkAvatarColors.identity14,
  identity15: darkAvatarColors.identity15,
  identity16: darkAvatarColors.identity16,
  identity17: darkAvatarColors.identity17,
  identity18: darkAvatarColors.identity18,
  identity19: darkAvatarColors.identity19,
  identity20: darkAvatarColors.identity20,
  identity21: darkAvatarColors.identity21,
  identity22: darkAvatarColors.identity22,
  identity23: darkAvatarColors.identity23,
  identity24: darkAvatarColors.identity24,
});

const darkSyntaxTheme = stylex.createTheme(syntaxColors, {
  keyword: darkSyntaxColors.keyword,
  string: darkSyntaxColors.string,
  comment: darkSyntaxColors.comment,
  number: darkSyntaxColors.number,
  type: darkSyntaxColors.type,
});

const darkShadowTheme = stylex.createTheme(shadows, { popup: darkShadows.popup });

// Apply to the document root so portaled controls inherit the same color scheme.
export const themeProps = {
  light: stylex.props(styles.root, styles.light),
  dark: stylex.props(
    styles.root,
    styles.dark,
    darkColorTheme,
    darkChartTheme,
    darkAvatarTheme,
    darkSyntaxTheme,
    darkShadowTheme,
  ),
} as const;

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export type ThemeContextValue = {
  readonly preference: ThemePreference;
  readonly resolved: ResolvedTheme;
  readonly setPreference: (next: ThemePreference) => void;
};

export type ThemeProviderProps = {
  readonly storageKey?: string | undefined;
  readonly defaultPreference?: ThemePreference | undefined;
  readonly children: ReactNode;
};

const DEFAULT_STORAGE_KEY = 'mechane-theme';
const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';
const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

const ThemeContext = createContext<ThemeContextValue | null>(null);

function isThemePreference(value: unknown): value is ThemePreference {
  switch (value) {
    case 'system':
    case 'light':
    case 'dark':
      return true;
    default:
      return false;
  }
}

function splitClassNames(className: string | undefined): ReadonlyArray<string> {
  if (className === undefined) {
    return [];
  }

  return className.split(/\s+/).filter((token) => token.length > 0);
}

function toCssPropertyName(key: string): string {
  if (key.startsWith('--')) {
    return key;
  }

  return key.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

const allThemeClasses: ReadonlyArray<string> = [
  ...new Set([...splitClassNames(themeProps.light.className), ...splitClassNames(themeProps.dark.className)]),
];

const allThemeStyleProperties: ReadonlyArray<string> = [
  ...new Set([
    ...Object.keys(themeProps.light.style ?? {}).map(toCssPropertyName),
    ...Object.keys(themeProps.dark.style ?? {}).map(toCssPropertyName),
  ]),
];

/** Applies the StyleX class names and inline style properties for `resolved` to `root` (defaults to `<html>`). */
export function applyDocumentTheme(resolved: ResolvedTheme, root?: HTMLElement): void {
  const target = root ?? (typeof document === 'undefined' ? undefined : document.documentElement);

  if (target === undefined) {
    return;
  }

  for (const token of allThemeClasses) {
    target.classList.remove(token);
  }

  for (const property of allThemeStyleProperties) {
    target.style.removeProperty(property);
  }

  const nextProps = themeProps[resolved];

  for (const token of splitClassNames(nextProps.className)) {
    target.classList.add(token);
  }

  if (nextProps.style !== undefined) {
    for (const [key, value] of Object.entries(nextProps.style)) {
      target.style.setProperty(toCssPropertyName(key), String(value));
    }
  }
}

function getDarkMediaQuery(): MediaQueryList | undefined {
  if (typeof globalThis.matchMedia !== 'function') {
    return undefined;
  }

  try {
    return globalThis.matchMedia(DARK_MEDIA_QUERY);
  } catch {
    return undefined;
  }
}

function readStoredPreference(storageKey: string, fallback: ThemePreference): ThemePreference {
  try {
    const stored = globalThis.localStorage.getItem(storageKey);

    return isThemePreference(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

function writeStoredPreference(storageKey: string, preference: ThemePreference): void {
  try {
    globalThis.localStorage.setItem(storageKey, preference);
  } catch {
    // Storage can be disabled in private browsing or restricted iframes.
  }
}

function readSystemTheme(): ResolvedTheme {
  const mediaQuery = getDarkMediaQuery();

  return mediaQuery?.matches === true ? 'dark' : 'light';
}

export function ThemeProvider({
  storageKey = DEFAULT_STORAGE_KEY,
  defaultPreference = 'system',
  children,
}: ThemeProviderProps): ReactNode {
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    readStoredPreference(storageKey, defaultPreference),
  );

  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(readSystemTheme);

  const resolved: ResolvedTheme = preference === 'system' ? systemTheme : preference;

  useIsomorphicLayoutEffect(() => {
    applyDocumentTheme(resolved);
  }, [resolved]);

  useEffect(() => {
    if (typeof globalThis.addEventListener !== 'function') {
      return;
    }

    function handleStorage(event: StorageEvent): void {
      if (event.key === storageKey || event.key === null) {
        setPreferenceState(readStoredPreference(storageKey, defaultPreference));
      }
    }

    globalThis.addEventListener('storage', handleStorage);

    return () => {
      globalThis.removeEventListener('storage', handleStorage);
    };
  }, [storageKey, defaultPreference]);

  useEffect(() => {
    const mediaQuery = getDarkMediaQuery();

    if (mediaQuery === undefined || typeof mediaQuery.addEventListener !== 'function') {
      return;
    }

    function handleChange(event: MediaQueryListEvent): void {
      setSystemTheme(event.matches ? 'dark' : 'light');
    }

    mediaQuery.addEventListener('change', handleChange);

    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  const setPreference = useCallback(
    (next: ThemePreference): void => {
      setPreferenceState(next);
      writeStoredPreference(storageKey, next);
    },
    [storageKey],
  );

  const contextValue = useMemo<ThemeContextValue>(
    () => ({ preference, resolved, setPreference }),
    [preference, resolved, setPreference],
  );

  return createElement(ThemeContext.Provider, { value: contextValue }, children);
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);

  if (value === null) {
    throw new Error('useTheme must be used within a ThemeProvider.');
  }

  return value;
}
