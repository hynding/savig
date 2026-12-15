// Saved commands and keyboard shortcut overrides (roadmap 17 slice 7, spec
// 2026-12-15-saved-commands-design). Both are per-user preferences (the app keeps them in local
// storage); this slice only holds and edits them. A saved command is a list of replay steps taken
// from the History panel; running it replays them on the current selection as ONE undo step.
import { newId } from '@savig/engine';
import { historyStepOf, isReplayableAction, recordHistoryStep, type ReplayStep } from '../historyLabels';
import type { SliceCreator } from '../store-internals';

type UserCommandKeys =
  | 'setKeyBinding' | 'resetKeyBinding' | 'resetAllKeyBindings' | 'setKeyBindings'
  | 'saveHistoryStepsAsCommand' | 'renameSavedCommand' | 'deleteSavedCommand' | 'setSavedCommands' | 'runReplaySteps';

/** Most steps one saved command keeps. */
export const SAVED_COMMAND_MAX_STEPS = 200;
export const SAVED_COMMAND_PREFIX = 'saved.';

export const createUserCommandsSlice: SliceCreator<UserCommandKeys> = (set, get) => ({
  setKeyBinding(commandId, chord) {
    set({ keyBindings: { ...get().keyBindings, [commandId]: chord } });
  },
  resetKeyBinding(commandId) {
    if (!(commandId in get().keyBindings)) return;
    const next = { ...get().keyBindings };
    delete next[commandId];
    set({ keyBindings: next });
  },
  resetAllKeyBindings() {
    set({ keyBindings: {} });
  },
  setKeyBindings(bindings) {
    set({ keyBindings: { ...bindings } });
  },
  saveHistoryStepsAsCommand(name, indices) {
    const h = get().history;
    const snapshots = [...h.past, h.present, ...h.future];
    const sorted = [...new Set(indices)].filter((i) => Number.isInteger(i) && i > 0 && i < snapshots.length).sort((a, b) => a - b);
    const steps = sorted.map((i) => historyStepOf(snapshots[i] as object));
    const trimmed = name.trim();
    if (!trimmed || sorted.length === 0 || sorted.length > SAVED_COMMAND_MAX_STEPS || steps.some((st) => !st)) {
      get().pushToast('error', sorted.length > SAVED_COMMAND_MAX_STEPS ? `A command can hold at most ${SAVED_COMMAND_MAX_STEPS} steps.` : 'Those steps cannot be replayed: pick steps made with tools, menus or the Inspector.');
      return null;
    }
    const id = newId();
    set({ savedCommands: [...get().savedCommands, { id, name: trimmed, steps: steps as ReplayStep[] }] });
    return id;
  },
  renameSavedCommand(id, name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    set({ savedCommands: get().savedCommands.map((c) => (c.id === id ? { ...c, name: trimmed } : c)) });
  },
  deleteSavedCommand(id) {
    set({ savedCommands: get().savedCommands.filter((c) => c.id !== id) });
    get().resetKeyBinding(`${SAVED_COMMAND_PREFIX}${id}`);
  },
  setSavedCommands(list) {
    set({ savedCommands: [...list] });
  },
  runReplaySteps(steps, label, runCommand, step) {
    const before = get().history.past.length;
    const start = get().history.present;
    for (const st of steps) {
      if ('command' in st) runCommand(st.command);
      else {
        const state = get();
        if (isReplayableAction(state, st.action)) ((state as unknown as Record<string, (...a: unknown[]) => unknown>)[st.action])(...structuredClone(st.args));
      }
    }
    const h = get().history;
    if (h.present === start || h.past.length <= before) return false;
    // Squash everything the steps committed into one undo step named after the command.
    const labels = get().historyLabels;
    set({
      history: { past: h.past.slice(0, before + 1), present: h.present, future: [] },
      historyLabels: { past: labels.past.slice(0, before + 1), present: label, future: [] },
    });
    recordHistoryStep(h.present, step ?? null);
    return true;
  },
});
