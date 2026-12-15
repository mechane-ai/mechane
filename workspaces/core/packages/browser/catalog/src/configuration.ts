import type { StorybookConfig } from '@storybook/react-vite';

type CatalogConfigurationInput = { readonly stories: ReadonlyArray<string>; readonly viteConfigurationPath: string };

export function catalogConfiguration({
  stories,
  viteConfigurationPath,
}: CatalogConfigurationInput): Readonly<StorybookConfig> {
  return {
    framework: { name: '@storybook/react-vite', options: { builder: { viteConfigPath: viteConfigurationPath } } },
    // A recipe's links and browser history belong to its canvas. Explicit external link targets still work.
    previewHead: (head = '') => head.replace(/<base target="_parent"\s*\/?>/iu, '<base target="_self" />'),
    addons: ['@storybook/addon-docs', '@storybook/addon-a11y', '@storybook/addon-themes'],
    stories: [...stories],
  };
}
