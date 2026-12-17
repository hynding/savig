// Layer parenting (roadmap 20, spec 2026-12-17-layer-parenting-design). Pick another object for
// this one to follow: it then moves, turns and scales with that object (and whatever that object
// sits in) without being grouped with it. Linking and unlinking keep it in place on screen.
import { store } from '@savig/editor-state';
import { layerParentVM } from '@savig/ui-core';
import { useEditorVM } from '../../store/store';
import styles from './Inspector.module.css';

export function LayerParentSection({ objectId }: { objectId: string }) {
  const vm = useEditorVM((s) => layerParentVM(s, objectId));
  if (!vm) return null;
  return (
    <div data-testid="inspector-layer-parent">
      <div className={styles.group}>Parent</div>
      <div className={styles.row}>
        <label htmlFor={`layer-parent-${objectId}`} title="Follow another object's move, turn and scale without grouping with it">
          Follows
        </label>
        <select
          id={`layer-parent-${objectId}`}
          aria-label="Parent layer"
          disabled={vm.grouped}
          value={vm.followId}
          onChange={(e) => store.getState().setObjectFollow(objectId, e.target.value || null)}
        >
          <option value="">None</option>
          {vm.options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </div>
      {vm.grouped && <div className={styles.hint}>Objects in a group follow their group.</div>}
      {vm.followers.length > 0 && (
        <div className={styles.hint} data-testid="layer-parent-followers">
          Followed by {vm.followers.join(', ')}
        </div>
      )}
    </div>
  );
}
