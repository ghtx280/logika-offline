import type { Task } from './types';

type CollectFn = () => any;
type MissingFn = () => string[];

export const mech = $state({
  collect: null as CollectFn | null,
  missing: null as MissingFn | null,
});
export function registerMech(c: CollectFn, m: MissingFn) {
  mech.collect = c; mech.missing = m;
}
export function unregisterMech() { mech.collect = null; mech.missing = null; }
