import { captureExoImport } from '@mechane/console-data';
import { StartClient } from '@tanstack/react-start/client';
import { startTransition } from 'react';
import { hydrateRoot } from 'react-dom/client';

captureExoImport();

startTransition(() => {
  hydrateRoot(document, <StartClient />);
});
