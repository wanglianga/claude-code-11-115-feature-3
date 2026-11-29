import { useSyncExternalStore } from 'react';
import { bilingualStore, type BilingualState } from '../state/bilingualStore';

export function useBilingual(): BilingualState {
  return useSyncExternalStore(bilingualStore.subscribe, bilingualStore.getSnapshot);
}
