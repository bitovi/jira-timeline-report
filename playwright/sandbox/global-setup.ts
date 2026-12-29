/**
 * Builds the React 19 worker report once for the sandbox tests (spec/045). It is its own package
 * (reports/react19/package.json) because the app is on React 18; its dependencies are installed here if missing.
 */
import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';

const REACT19 = fileURLToPath(new URL('./reports/react19', import.meta.url));
export const REACT19_REPORT = fileURLToPath(new URL('../test-results/worker-reports/react19.html', import.meta.url));

export default function globalSetup() {
  if (!existsSync(`${REACT19}/node_modules/react-dom`)) {
    execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: REACT19, stdio: 'inherit' });
  }
  execFileSync(
    'node',
    ['scripts/custom-reports/build-worker-report.mjs', 'playwright/sandbox/reports/react19/Report.tsx', REACT19_REPORT],
    { stdio: 'inherit' },
  );
}
