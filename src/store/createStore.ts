export type StoreListener<S> = (state: S, prev: S) => void;
export type StorePartial<S> = Partial<S> | ((state: S) => Partial<S>);

export interface StoreApi<S extends object> {
  getState: () => S;
  setState: (partial: StorePartial<S>) => void;
  subscribe: (listener: StoreListener<S>) => () => void;
  subscribeSelector: <T>(
    selector: (state: S) => T,
    listener: (next: T, prev: T) => void,
    isEqual?: (a: T, b: T) => boolean,
  ) => () => void;
  reset: () => void;
}

function hasStateChange<S extends object>(state: S, patch: Partial<S>): boolean {
  for (const key of Object.keys(patch) as (keyof S)[]) {
    if (!Object.is(state[key], patch[key])) return true;
  }
  return false;
}

export function createStore<S extends object>(initialState: S | (() => S)): StoreApi<S> {
  const resolveInitial = (): S =>
    typeof initialState === "function" ? (initialState as () => S)() : { ...initialState };

  let state = resolveInitial();
  const listeners = new Set<StoreListener<S>>();

  const notify = (next: S, prev: S) => {
    for (const listener of listeners) listener(next, prev);
  };

  const api: StoreApi<S> = {
    getState: () => state,
    setState: (partial) => {
      const patch = typeof partial === "function" ? partial(state) : partial;
      if (!patch || !hasStateChange(state, patch)) return;
      const prev = state;
      state = { ...state, ...patch };
      notify(state, prev);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeSelector: (selector, listener, isEqual = Object.is) => {
      let current = selector(state);
      return api.subscribe((nextState) => {
        const next = selector(nextState);
        if (isEqual(current, next)) return;
        const prev = current;
        current = next;
        listener(next, prev);
      });
    },
    reset: () => {
      const next = resolveInitial();
      if (!hasStateChange(state, next)) return;
      const prev = state;
      state = next;
      notify(state, prev);
    },
  };

  return api;
}
