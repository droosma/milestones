// Imported before any schema exists. zod probes for `eval` when it builds an
// object schema, and the Content-Security-Policy (public/_headers) reports that
// probe as a violation. `jitless` skips it.
import { config } from 'zod';

config({ jitless: true });
