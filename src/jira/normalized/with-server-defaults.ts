import { getParallelWorkLimitDefault, getVelocityDefault } from './defaults';
import type { NormalizeIssueConfig } from './normalize';

type ServerInfo = { baseUrl: string };
type Options = Partial<NormalizeIssueConfig> & Record<string, unknown>;

/**
 * Layers the server-derived defaults onto team settings: `getUrl` (which needs the site's
 * `baseUrl`) and the fallbacks to the default velocity and track count when a team has none.
 *
 * Applied on the read side — by `derivedIssuesRequestData` and route-data's `normalizeConfiguration`
 * — never by whoever writes `normalizeOptions`. A Teams save and a what-if capacity override both
 * write raw team settings, and when this used to be applied only on the initial load, a save
 * silently dropped `getUrl` and every work-item link became `javascript://`.
 *
 * Lives here (pure, no app state) so the custom-report SDK can rebuild the same configuration
 * inside its sandbox frame (spec/045).
 */
export function withServerDefaults(serverInfo: ServerInfo, normalizeOptions?: Options | null) {
  const { getVelocity, getParallelWorkLimit, ...otherNormalizeParams } = normalizeOptions ?? {};
  type VelocityArgs = Parameters<NormalizeIssueConfig['getVelocity']>;
  type TracksArgs = Parameters<NormalizeIssueConfig['getParallelWorkLimit']>;
  return {
    getUrl({ key }: { key: string }) {
      return serverInfo.baseUrl + '/browse/' + key;
    },
    getVelocity(...args: VelocityArgs) {
      for (const method of [getVelocity, getVelocityDefault]) {
        // Cast: the app's overrides and the defaults take the same arguments in practice.
        const value = (method as ((...a: VelocityArgs) => number | null | undefined) | undefined)?.(...args);
        if (value != null) return value;
      }
    },
    getParallelWorkLimit(...args: TracksArgs) {
      for (const method of [getParallelWorkLimit, getParallelWorkLimitDefault]) {
        const value = (method as ((...a: TracksArgs) => number | null | undefined) | undefined)?.(...args);
        if (value != null) return value;
      }
    },
    ...otherNormalizeParams,
  };
}
