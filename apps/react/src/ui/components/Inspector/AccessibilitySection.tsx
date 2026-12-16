// Accessibility for published HTML (roadmap 19, spec 2026-12-16-accessible-html-design): what a
// screen reader announces for this object and where keyboard focus goes on the published page.
// Text commits on blur (or Enter), so typing is one undo step.
import { store } from '@savig/editor-state';
import { accessibilityVM } from '@savig/ui-core';
import { useEditorVM } from '../../store/store';
import styles from './Inspector.module.css';

const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur();
};

export function AccessibilitySection({ objectId }: { objectId: string }) {
  const vm = useEditorVM((s) => accessibilityVM(s, objectId));
  if (!vm) return null;
  const set = (patch: Parameters<ReturnType<typeof store.getState>['setAccessibility']>[0]) => store.getState().setAccessibility(patch, [objectId]);
  return (
    <div data-testid="inspector-accessibility">
      <div className={styles.group}>Accessibility</div>
      <div className={styles.row}>
        <label htmlFor={`a11y-name-${objectId}`} title="What a screen reader announces for it on the published page">
          Name
        </label>
        <input
          id={`a11y-name-${objectId}`}
          key={`n:${vm.name}`}
          aria-label="Accessible name"
          placeholder={vm.clickable ? vm.fallbackName : 'Not announced'}
          defaultValue={vm.name}
          disabled={vm.hidden}
          onKeyDown={blurOnEnter}
          onBlur={(e) => {
            if (e.currentTarget.value.trim() !== vm.name) set({ name: e.currentTarget.value });
          }}
        />
      </div>
      <div className={styles.row}>
        <label htmlFor={`a11y-desc-${objectId}`}>Description</label>
        <input
          id={`a11y-desc-${objectId}`}
          key={`d:${vm.description}`}
          aria-label="Accessible description"
          defaultValue={vm.description}
          disabled={vm.hidden}
          onKeyDown={blurOnEnter}
          onBlur={(e) => {
            if (e.currentTarget.value.trim() !== vm.description) set({ description: e.currentTarget.value });
          }}
        />
      </div>
      <div className={styles.row}>
        <label htmlFor={`a11y-tab-${objectId}`} title="Keyboard order on the page: 1 is first. Blank: buttons follow the drawing order.">
          Tab order
        </label>
        <input
          id={`a11y-tab-${objectId}`}
          key={`t:${vm.tabIndex}`}
          aria-label="Tab order"
          type="number"
          min={1}
          step={1}
          placeholder="Auto"
          defaultValue={vm.tabIndex ?? ''}
          disabled={vm.hidden}
          onKeyDown={blurOnEnter}
          onBlur={(e) => {
            const raw = e.currentTarget.value.trim();
            const n = raw === '' ? null : Math.round(Number(raw));
            if (n !== null && !(n >= 1)) {
              e.currentTarget.value = vm.tabIndex === null ? '' : String(vm.tabIndex);
              return;
            }
            if (n !== vm.tabIndex) set({ tabIndex: n });
          }}
        />
      </div>
      {!vm.clickable && (
        <label className={styles.check} title="Decoration: screen readers skip it">
          <input type="checkbox" aria-label="Hide from screen readers" checked={vm.hidden} onChange={(e) => set({ hidden: e.target.checked })} />
          Hide from screen readers
        </label>
      )}
      {vm.clickable && !vm.name && <div className={styles.hint}>Give this button a name: screen readers would call it "{vm.fallbackName}".</div>}
    </div>
  );
}
