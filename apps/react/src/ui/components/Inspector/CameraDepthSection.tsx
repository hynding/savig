// Camera depth and attach to camera (roadmap 16, spec 2026-12-14-camera-depth). Depth places the
// object behind (+) or in front of (−) the camera's focal plane so camera moves parallax it;
// Attach to camera keeps it fixed on the artboard like a HUD. The Stage shows the parallax while
// looking through the camera (Camera tool or preview).
import { useEffect, useRef, useState } from 'react';
import { store } from '@savig/editor-state';
import { cameraDepthVM } from '@savig/ui-core';
import { useEditorVM } from '../../store/store';
import styles from './Inspector.module.css';

export function CameraDepthSection({ objectId }: { objectId: string }) {
  const vm = useEditorVM((s) => cameraDepthVM(s, objectId));
  const value = vm?.depth ?? null;
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value === null ? '' : String(value));
  }, [value]);
  if (!vm) return null;

  const commit = () => {
    const text = draft.trim();
    if (text === '') {
      if (value !== null) store.getState().setObjectDepth(null, [objectId]);
      return;
    }
    const n = Number(text);
    if (!Number.isFinite(n)) {
      setDraft(value === null ? '' : String(value));
      return;
    }
    const clamped = Math.min(vm.max, Math.max(vm.min, n));
    if (clamped !== value) store.getState().setObjectDepth(clamped, [objectId]);
    if (clamped !== n) setDraft(String(clamped));
  };

  const hint = vm.attached
    ? 'Stays put on the artboard while the camera moves.'
    : vm.inherited ?? (vm.panPercent !== null && vm.panPercent !== 100 ? `Moves ${vm.panPercent}% as fast as the focal plane when the camera pans.` : null);

  return (
    <div data-testid="inspector-camera-depth">
      <div className={styles.group}>Camera depth</div>
      <div className={styles.row}>
        <label htmlFor={`camera-depth-${objectId}`} title="Distance behind (+) or in front of (−) the camera's focal plane, in px. Far layers drift slowly when the camera moves, near ones rush past.">
          Depth
        </label>
        <input
          id={`camera-depth-${objectId}`}
          aria-label="Camera depth"
          type="number"
          step={50}
          min={vm.min}
          max={vm.max}
          placeholder="0"
          disabled={vm.attached}
          value={draft}
          onFocus={() => {
            focused.current = true;
          }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            focused.current = false;
            commit();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit();
              (e.target as HTMLInputElement).blur();
            }
          }}
        />
      </div>
      <label className={styles.check} title="Keep this fixed on the artboard while the camera moves, like a HUD or a caption">
        <input
          type="checkbox"
          aria-label="Attach to camera"
          checked={vm.attached}
          onChange={(e) => store.getState().setAttachToCamera(e.target.checked, [objectId])}
        />
        Attach to camera
      </label>
      {hint && <div className={styles.hint} data-testid="camera-depth-hint">{hint}</div>}
      {!vm.hasCamera && (vm.depth !== null || vm.attached) && (
        <div className={styles.hint}>Add a camera (Camera tool) to see it.</div>
      )}
    </div>
  );
}
