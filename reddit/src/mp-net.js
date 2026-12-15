import { connectRealtime } from '@devvit/web/client';
// Exposes the Devvit realtime client to the (non-module-scoped) game script.
globalThis.wbcNet ??= { connectRealtime };
