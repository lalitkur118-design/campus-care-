import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiFetch, setToken, getToken, createComplaint } from '@/lib/api';

const ok = body => ({ ok: true, status: 200, json: async () => body });
const fail = (status, body) => ({ ok: false, status, json: async () => body });

describe('api client', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends the bearer token and JSON content type', async () => {
    setToken('abc'); fetch.mockResolvedValue(ok({ fine: true }));
    await apiFetch('/auth/me');
    const [, init] = fetch.mock.calls[0];
    expect(init.headers.Authorization).toBe('Bearer abc'); expect(init.headers['Content-Type']).toBe('application/json');
  });
  it('lets the browser set multipart headers for uploads', async () => {
    fetch.mockResolvedValue(ok({ complaint: { _id: '1' } }));
    await createComplaint({ title: 'T', category: 'Mess', description: 'long enough text' }, [new File(['x'], 'a.png', { type: 'image/png' })]);
    const [, init] = fetch.mock.calls[0];
    expect(init.body).toBeInstanceOf(FormData); expect(init.headers['Content-Type']).toBeUndefined(); expect(init.body.getAll('images')).toHaveLength(1);
  });
  it('surfaces server messages and status', async () => {
    fetch.mockResolvedValue(fail(400, { message: 'Bad thing', code: 'X' }));
    await expect(apiFetch('/x')).rejects.toMatchObject({ message: 'Bad thing', status: 400, data: { code: 'X' } });
  });
  it('clears the session and notifies the app on 401', async () => {
    setToken('stale'); const listener = vi.fn(); window.addEventListener('campus-care:unauthorized', listener);
    fetch.mockResolvedValue(fail(401, { message: 'Invalid or expired token' }));
    await expect(apiFetch('/auth/me')).rejects.toThrow();
    expect(getToken()).toBeNull(); expect(listener).toHaveBeenCalled(); window.removeEventListener('campus-care:unauthorized', listener);
  });
  it('does not treat a failed login as an expired session', async () => {
    setToken('keep'); const listener = vi.fn(); window.addEventListener('campus-care:unauthorized', listener);
    fetch.mockResolvedValue(fail(401, { message: 'Invalid credentials' }));
    await expect(apiFetch('/auth/login', { method: 'POST', body: '{}' })).rejects.toThrow('Invalid credentials');
    expect(listener).not.toHaveBeenCalled(); window.removeEventListener('campus-care:unauthorized', listener);
  });
  it('reports network failure clearly', async () => {
    fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(apiFetch('/x')).rejects.toThrow(/Cannot reach the server/);
  });
});
