import { captureExoHandoff } from '@mechane/console-data';
import { StartClient } from '@tanstack/react-start/client';
import { startTransition } from 'react';
import { hydrateRoot } from 'react-dom/client';

captureExoHandoff();

startTransition(() => {
  hydrateRoot(document, <StartClient />);
});
