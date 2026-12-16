import { useState } from 'react';

/**
 * An editable copy of a saved value (e.g. a form field) that resets whenever the saved value
 * changes, such as after a save or a refetch. Adjusting state during render, as React
 * recommends, rather than in an effect, which would render twice.
 */
export function useSyncedState<T>(source: T): [T, (value: T) => void] {
  const [value, setValue] = useState(source);
  const [prev, setPrev] = useState(source);
  if (!Object.is(source, prev)) {
    setPrev(source);
    setValue(source);
  }
  return [value, setValue];
}
