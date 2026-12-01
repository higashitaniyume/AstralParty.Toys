import { useCallback, useMemo } from 'react';
import { post } from '@/bridge/host';
import type { TargetUnsupportedKey } from '@/bridge/protocol';
import { useAppStore } from '@/stores/appStore';

export function useTargetGuard() {
  const targetChanged = useAppStore((s) => s.targetChanged);
  const gameProfiles = useAppStore((s) => s.gameProfiles);

  const isMobileTarget = targetChanged?.kind === 'mobile';
  const unsupportedSet = useMemo(
    () => new Set<string>(isMobileTarget ? targetChanged?.unsupported ?? [] : []),
    [isMobileTarget, targetChanged?.unsupported],
  );

  const isUnsupported = useCallback(
    (capability: TargetUnsupportedKey | string) => isMobileTarget && unsupportedSet.has(capability),
    [isMobileTarget, unsupportedSet],
  );

  const switchToLocal = useCallback(() => {
    const localTarget = gameProfiles?.targets?.find((t) => t.kind === 'local');
    post({ type: 'targetSetActive', id: localTarget ? localTarget.id : 'local:' });
  }, [gameProfiles]);

  return {
    isMobileTarget,
    target: targetChanged,
    isUnsupported,
    switchToLocal,
  };
}
