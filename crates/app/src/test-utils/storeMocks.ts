/**
 * Typed mock factories for Zustand stores.
 * If a store's shape changes, these factories produce compile errors
 * instead of silent test passes.
 *
 * Usage in test files:
 *
 *   import { createMockStore } from "../../test-utils/storeMocks";
 *   import type { GraphState } from "../../stores/graphStore";
 *   const mockGraphStore = createMockStore<Pick<GraphState, "selectNode">>({
 *     selectNode: vi.fn(),
 *   });
 */

/**
 * Create a mock store that type-checks against the real store shape.
 * Supports direct selector calls (like Zustand hooks), plus getState/setState.
 */
export function createMockStore<T extends object>(
  defaults: T,
): { getState: () => T; setState: (partial: Partial<T>) => void } & ((
  selector: (s: T) => unknown,
) => unknown) {
  let state = { ...defaults };
  const store = ((selector: (s: T) => unknown) => selector(state)) as {
    getState: () => T;
    setState: (partial: Partial<T>) => void;
  } & ((selector: (s: T) => unknown) => unknown);
  store.getState = () => state;
  store.setState = (partial: Partial<T>) => {
    state = { ...state, ...partial };
  };
  return store;
}
