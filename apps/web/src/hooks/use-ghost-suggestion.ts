import { useCallback, useEffect, useRef, useState } from 'react';
import { GhostSuggestionController } from '../api/ghost-suggestion';

/** Hook ghost completion untuk satu textarea; state hanya di memori komponen. */
export function useGhostSuggestion(value: string, enabled = true) {
  const [preview, setPreview] = useState<{ suggestion: string; snapshot: string }>({
    suggestion: '',
    snapshot: '',
  });
  const controllerRef = useRef<GhostSuggestionController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new GhostSuggestionController({
      onSuggestion: (suggestion, snapshot) => setPreview({ suggestion, snapshot }),
    });
  }
  const controller = controllerRef.current;

  useEffect(() => {
    if (!enabled) {
      controller.clear();
      return;
    }
    controller.onValueChange(value);
  }, [controller, enabled, value]);

  const clear = useCallback(() => controller.clear(), [controller]);
  const accept = useCallback(
    (currentValue: string, caret: number) => controller.accept(currentValue, caret),
    [controller],
  );

  return {
    suggestion: preview.suggestion,
    snapshot: preview.snapshot,
    clear,
    accept,
  };
}
