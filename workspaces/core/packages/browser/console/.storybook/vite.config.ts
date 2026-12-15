import { defineConfig } from 'vite';

// Storybook renders views independently of Start's application and prerender plugins.
export default defineConfig({ resolve: { dedupe: ['@mechane-ai/elements'] } });
