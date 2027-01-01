import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

const subscribe = (changed: () => void) => {
  const sub = AppState.addEventListener('change', changed);
  return () => sub.remove();
};
const inFront = () => AppState.currentState === 'active';

/** Whether the app is on screen: nothing is read from the computer while it is not. */
export const useForeground = (): boolean => useSyncExternalStore(subscribe, inFront);
