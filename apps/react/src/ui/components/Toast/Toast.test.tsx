import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastHost } from './Toast';
import { useEditor } from '../../store/store';

beforeEach(() => useEditor.setState({ toasts: [] }));

it('renders toasts and dismisses on click', async () => {
  useEditor.getState().pushToast('error', 'Import failed');
  render(<ToastHost />);
  expect(screen.getByText('Import failed')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
  expect(screen.queryByText('Import failed')).not.toBeInTheDocument();
});

it('renders a toast action that runs and dismisses', async () => {
  const run = vi.fn();
  useEditor.getState().pushToast('info', 'Exported a.svg', { label: 'Show in Finder', run });
  render(<ToastHost />);
  await userEvent.click(screen.getByRole('button', { name: 'Show in Finder' }));
  expect(run).toHaveBeenCalledOnce();
  expect(useEditor.getState().toasts).toHaveLength(0);
});
