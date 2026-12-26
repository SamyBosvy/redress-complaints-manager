import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaseQuickResolution } from './case-quick-resolution';
import { isoToDisplay } from './date-input';
import { toFirmLocal } from '@/lib/dates';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));

function renderQuickResolution() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const complaint = {
    id: 'case-1', org_id: 'org-1', country_code: 'GB', status: 'received',
    received_at: new Date(Date.now() - 60_000).toISOString(), quick_resolution: false,
  };
  render(<QueryClientProvider client={client}><CaseQuickResolution c={complaint} letters={[]} canChange onSaved={vi.fn(async () => {})} /></QueryClientProvider>);
}

async function openEditor() {
  fireEvent.click(await screen.findByRole('button', { name: 'Record acceptance' }));
  return await screen.findByRole('dialog', { name: 'Record the customer’s acceptance' });
}

afterEach(() => { cleanup(); rpc.mockReset(); });
beforeEach(() => {
  rpc.mockImplementation(async (name: string) => name === 'quick_resolution_deadline'
    ? { data: '2099-12-31', error: null }
    : { data: null, error: null });
});

describe('quick resolution acceptance date and time', () => {
  it('does not crash when the date is cleared and entered again', async () => {
    renderQuickResolution();
    const dialog = await openEditor();
    const date = within(dialog).getByRole('textbox', { name: 'Accepted on' });
    const time = within(dialog).getByRole('textbox', { name: 'Time accepted' });
    fireEvent.change(date, { target: { value: '' } });
    await waitFor(() => expect(time).toHaveValue(''));
    fireEvent.change(date, { target: { value: isoToDisplay(toFirmLocal(new Date()).slice(0, 10)) } });
    expect(screen.getByRole('dialog', { name: 'Record the customer’s acceptance' })).toBeInTheDocument();
    expect(time).toHaveValue('');
  });

  it('does not save the previous time when the visible time is invalid', async () => {
    renderQuickResolution();
    const dialog = await openEditor();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'How the customer accepted' }), { target: { value: 'Customer accepted the refund on the phone.' } });
    const time = within(dialog).getByRole('textbox', { name: 'Time accepted' });
    fireEvent.change(time, { target: { value: '25:00' } });
    const save = within(dialog).getByRole('button', { name: 'Record acceptance' });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(await within(dialog).findByText('Enter a time as hh:mm (00:00–23:59).')).toBeInTheDocument();
    expect(rpc.mock.calls.filter(([name]) => name === 'record_quick_resolution')).toHaveLength(0);
    expect(time).toHaveValue('25:00');
  });
});
