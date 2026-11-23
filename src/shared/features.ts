/**
 * Feature flags. Network multiplayer is scaffolded but intentionally hidden
 * until the transport and security work is ready.
 *
 * `testTools` is compile-time only (freeze §5.2 / P1-01): the sandbox section
 * and `test:*` IPC must not exist in release builds. The default is `false`;
 * a dev/QA build opts in with `VITE_TEST_TOOLS=1` (for example
 * `VITE_TEST_TOOLS=1 npm run dev`). Release builds leave the variable unset,
 * so the flag compiles to `false` — there is no runtime toggle and no
 * hard-coded `true`.
 */
const testToolsBuildFlag = import.meta.env.VITE_TEST_TOOLS

export const FEATURE_FLAGS = {
  network: false,
  testTools: testToolsBuildFlag === '1' || testToolsBuildFlag === 'true'
} as const

export type FeatureFlag = keyof typeof FEATURE_FLAGS

export function isFeatureEnabled(flag: FeatureFlag): boolean {
  return FEATURE_FLAGS[flag]
}
