# Themes, tokens and styles

## The default setup

Import `@mechane-ai/elements/styles.css` once. The package ships compiled ESM, declarations and CSS, so an ordinary
React app needs no StyleX compiler. The light theme works with no class. The application installs its own reset and
fonts.

Wrap your application root in `ThemeProvider` from `@mechane-ai/elements/theme` to persist `'system' | 'light' | 'dark'`
preference and sync `themeProps` onto `document.documentElement` automatically so portaled menus, dialogs and tooltips
inherit the active theme. Read or update the preference anywhere with `useTheme()`.

```tsx
import '@mechane-ai/elements/styles.css';
import { ThemeProvider, useTheme } from '@mechane-ai/elements/theme';
import type { ReactNode } from 'react';

export function App({ children }: { readonly children: ReactNode }) {
  return <ThemeProvider defaultPreference="system">{children}</ThemeProvider>;
}
```

For SSR document roots or isolated previews without a provider, import `themeProps` or `applyDocumentTheme` from
`@mechane-ai/elements/theme` and spread `themeProps.light` or `themeProps.dark` onto its own wrapper element (never
merge it onto an element that spreads another `className`, or the later `className` replaces the theme silently).

## Appearance comes from the components

- Choose a named `variant`, `tone` or `density`. There is no size, padding or radius prop.
- `xstyle`, where a part supports it, accepts placement such as width or alignment.
- Compose another element through `render`, as in `<Dialog.Trigger render={<Button />}>`. The rendered element keeps its
  own semantics, so a link stays a link.
- Do not restyle a control with a class that targets its internals. Fix spacing in the layout that places it.
- Text fields use 16px text on a coarse pointer and standalone controls give 44px targets. Leave both alone.

## CSS layers

Put reset rules in the `reset` layer. Elements rules use the StyleX `priority` layers. Keep those layers at the top
level: wrapping the Elements stylesheet in another layer lets a base rule override hover and focus states. Ordinary
unlayered application rules override the package.

## Tokens in your own styles

`@mechane-ai/elements/tokens` exports compiled runtime token references for colors, spacing, type, radii, motion and
chart colors. Use them in StyleX, CSS custom properties, or CSS-in-JS stylesheets — never in JSX `style={{ ... }}`
inline attributes (which are rejected by `mechane-elements-check`'s `mechane/no-inline-style` rule) or ad-hoc utility
layout `className`s (`mechane/no-adhoc-layout-classname`).

For StyleX authoring, import variables from `/tokens.stylex` and compile-time constants, such as
`conditions.coarsePointer`, from `/constants.stylex`. With Vite and StyleX 0.19.1:

```ts
import stylex from '@stylexjs/unplugin/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    stylex({
      useCSSLayers: true,
      debug: false,
      runtimeInjection: false,
      unstable_moduleResolution: { type: 'commonJS' },
      externalPackages: ['@mechane-ai/elements'],
    }),
  ],
  resolve: { alias: [{ find: /^@mechane-ai\/elements\/tokens\.stylex$/, replacement: '@mechane-ai/elements/tokens' }] },
});
```

The alias uses the compiled variable references without emitting the defaults again over the selected theme. Keep
`/constants.stylex` direct. Override roles with `stylex.createTheme(colors, ...)` using `colors` from `/tokens.stylex`.

Derive a CSS dimension from a token with CSS `calc()`. JavaScript arithmetic on a token produces an invalid declaration.

## A nonce policy

When the Content Security Policy requires nonces, wrap the tree in `CSPProvider` from `@mechane-ai/elements/csp` with
the request's nonce, and keep that nonce through hydration. The application generates the nonce and owns the policy.
