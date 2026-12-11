// After tsc: the vendored bridge code keeps its licence next to it in dist.
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('dist/src/vendor/bridge', { recursive: true });
copyFileSync('src/vendor/bridge/LICENSE', 'dist/src/vendor/bridge/LICENSE');
