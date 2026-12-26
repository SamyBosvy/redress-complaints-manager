import { useState } from 'react';
import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DateInput, dateEntryErrors } from './date-input';
import { DateTimeInput } from './date-time-input';

afterEach(cleanup);
function Entry({ save, french = false }: { save: (value: string) => void; french?: boolean }) {
  const [value, setValue] = useState('2026-12-24T12:30');
  const [sent, setSent] = useState('2026-12-01');
  const [error, setError] = useState('');
  return <form noValidate onSubmit={e => {
    e.preventDefault();
    const errors = dateEntryErrors(e.currentTarget);
    setError(Object.values(errors).join('; '));
    if (!Object.keys(errors).length) save(french ? sent : value);
  }}>
    <DateTimeInput name="received_at" value={value} onChange={setValue} max="2026-12-26T23:59" />
    {french && <DateInput aria-label="Sent date" name="customer_sent_on" value={sent} onChange={e => setSent(e.target.value)} max="2026-12-24" />}
    <button>Save</button><p role="alert">{error}</p>
  </form>;
}
describe('date entry in noValidate forms', () => {
  it.each(['01/12/26', '31/02/2026', '27/12/2026'])('blocks invalid/out-of-range received date %s instead of saving the previous date', raw => {
    const save = vi.fn(); render(<Entry save={save} />);
    fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: raw } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).not.toBe('');
  });
  it('blocks an invalid French sending date and permits correction', () => {
    const save = vi.fn(); render(<Entry save={save} french />);
    const date = screen.getByRole('textbox', { name: 'Sent date' });
    fireEvent.change(date, { target: { value: '01/12/26' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(date, { target: { value: '02/12/2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledWith('2026-12-02');
  });
  it('commits 9:05 before submit, without requiring blur', () => {
    const save = vi.fn(); render(<Entry save={save} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Time' }), { target: { value: '9:05' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Save' }).closest('form')!);
    expect(save).toHaveBeenCalledWith('2026-12-24T09:05');
  });
  it.each(['25:00', '9:', ''])('blocks invalid time %s and preserves it after blur', raw => {
    const save = vi.fn(); render(<Entry save={save} />);
    const time = screen.getByRole('textbox', { name: 'Time' });
    fireEvent.change(time, { target: { value: raw } }); fireEvent.blur(time);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).not.toHaveBeenCalled(); expect(time).toHaveValue(raw);
  });
});