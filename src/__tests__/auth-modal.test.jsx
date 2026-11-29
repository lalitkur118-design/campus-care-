import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const api = vi.hoisted(() => ({ registerStudent: vi.fn(), verifyRegistration: vi.fn(), resendRegistrationOtp: vi.fn(), forgotPassword: vi.fn(), resetPassword: vi.fn() }));
vi.mock('@/lib/api', () => api);
const signIn = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ signIn }) }));
import { AuthModal } from '@/components/AuthModal';

const setup = (props = {}) => render(<AuthModal open onClose={vi.fn()} onAuthSuccess={vi.fn()} {...props} />);
beforeEach(() => { Object.values(api).forEach(m => m.mockReset()); signIn.mockReset(); });

describe('login', () => {
  it('requires both fields, then signs in with the identifier', async () => {
    const onAuthSuccess = vi.fn(); signIn.mockResolvedValue({ error: null, user: { role: 'student' } });
    setup({ onAuthSuccess });
    await userEvent.click(screen.getByRole('button', { name: 'Login' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/enter your email/i); expect(signIn).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/email, roll number, mobile or username/i), '2307352400010');
    await userEvent.type(screen.getByLabelText(/^password/i), 'Secret123');
    await userEvent.click(screen.getByRole('button', { name: 'Login' }));
    await waitFor(() => expect(onAuthSuccess).toHaveBeenCalled()); expect(signIn).toHaveBeenCalledWith('2307352400010', 'Secret123');
  });
  it('shows the server message when verification is not finished', async () => {
    signIn.mockResolvedValue({ error: 'Finish verifying your email address to complete registration.' });
    setup();
    await userEvent.type(screen.getByLabelText(/email, roll number/i), 'a@recb.ac.in'); await userEvent.type(screen.getByLabelText(/^password/i), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Login' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/finish verifying/i);
  });
  it('can show and hide the password', async () => {
    setup(); const input = screen.getByLabelText(/^password/i);
    expect(input).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: /show password/i })); expect(input).toHaveAttribute('type', 'text');
    await userEvent.click(screen.getByRole('button', { name: /hide password/i })); expect(input).toHaveAttribute('type', 'password');
  });
});

describe('registration', () => {
  async function fill(overrides = {}) {
    const v = { name: 'Asha Rao', email: 'asha@recb.ac.in', enroll: '2307352400010', mobile: '9876543210', pw: 'Secret123', confirm: undefined, ...overrides };
    await userEvent.click(screen.getByRole('button', { name: /new student/i }));
    await userEvent.type(screen.getByLabelText(/full name/i), v.name); await userEvent.type(screen.getByLabelText(/official college email/i), v.email);
    await userEvent.type(screen.getByLabelText(/roll number/i), v.enroll); await userEvent.type(screen.getByLabelText(/mobile number/i), v.mobile);
    await userEvent.type(screen.getByLabelText(/^password/i), v.pw); await userEvent.type(screen.getByLabelText(/confirm password/i), v.confirm ?? v.pw);
    await userEvent.click(screen.getByRole('button', { name: /register and send/i }));
  }
  it.each([
    [{ email: 'asha@gmail.com' }, /@recb\.ac\.in/], [{ enroll: '2317352400010' }, /0735/],
    [{ enroll: '230735240001' }, /13 digits/], [{ enroll: '0735230130034' }, /0735/], [{ enroll: '23073524000ab' }, /13 digits/],
    [{ mobile: '12345' }, /mobile/i], [{ mobile: '5876543210' }, /mobile/i], [{ pw: 'weakpass' }, /uppercase|number/i], [{ confirm: 'Different123' }, /do not match/i]
  ])('blocks invalid input before calling the API (%j)', async (overrides, message) => {
    setup(); await fill(overrides);
    expect(await screen.findByRole('alert')).toHaveTextContent(message); expect(api.registerStudent).not.toHaveBeenCalled();
  });
  it('shows only the email verification step: no SMS field, status, or resend', async () => {
    api.registerStudent.mockResolvedValue({ requestId: 'r1', status: 'PENDING_VERIFICATION', emailVerified: false, resendCooldownSeconds: 60, otpExpiresInSeconds: 600, message: 'A 6-digit verification code has been sent to your registered email address.' });
    setup(); await fill();
    expect(await screen.findByText(/a 6-digit verification code has been sent to your registered email address/i)).toBeInTheDocument();
    expect(screen.getByText('asha@recb.ac.in')).toBeInTheDocument();
    expect(screen.getByLabelText(/email verification code/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verify Email' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /resend email otp/i })).toBeInTheDocument();
    expect(screen.getByText(/code expires in \d+:\d{2}/i)).toBeInTheDocument(); expect(screen.getByText(/5 attempts/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/sms/i)).not.toBeInTheDocument(); expect(screen.queryByText(/sms/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/mobile number is verified|verify your mobile/i)).not.toBeInTheDocument();
    expect(api.registerStudent.mock.calls[0][0]).toMatchObject({ mobile: '9876543210' }); // the mobile number is still collected as contact information
  });
  it('verifies the email code and activates the account automatically', async () => {
    api.registerStudent.mockResolvedValue({ requestId: 'r1', status: 'PENDING_VERIFICATION', emailVerified: false, message: 'Code sent.' });
    api.verifyRegistration.mockResolvedValueOnce({ requestId: 'r1', status: 'ACTIVATED', emailVerified: true, message: 'Email verified. Your account is active.' });
    setup(); await fill();
    await userEvent.type(await screen.findByLabelText(/email verification code/i), '123456'); await userEvent.click(screen.getByRole('button', { name: 'Verify Email' }));
    expect(await screen.findByText(/your account is active/i)).toBeInTheDocument();
    expect(screen.queryByText(/admin approval/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /sign in/i })).toBeInTheDocument();
    expect(api.verifyRegistration).toHaveBeenCalledTimes(1); expect(api.verifyRegistration).toHaveBeenCalledWith('r1', '123456');
    expect(api.registerStudent.mock.calls[0][0]).not.toHaveProperty('confirm');
  });
  it('rejects a code that is not 6 digits without calling the API, and shows server errors', async () => {
    api.registerStudent.mockResolvedValue({ requestId: 'r1', status: 'PENDING_VERIFICATION', emailVerified: false, message: 'Code sent.' });
    api.verifyRegistration.mockRejectedValue(Object.assign(new Error('Incorrect code.'), { status: 400 }));
    setup(); await fill();
    await userEvent.type(await screen.findByLabelText(/email verification code/i), '123'); await userEvent.click(screen.getByRole('button', { name: 'Verify Email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/6-digit code/i); expect(api.verifyRegistration).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/email verification code/i), '456'); await userEvent.click(screen.getByRole('button', { name: 'Verify Email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/incorrect code/i);
  });
  it('treats a repeated verification of an active account as success', async () => {
    api.registerStudent.mockResolvedValue({ requestId: 'r1', status: 'PENDING_VERIFICATION', emailVerified: false, message: 'Code sent.' });
    api.verifyRegistration.mockRejectedValue(Object.assign(new Error('Already active'), { status: 409 }));
    setup(); await fill();
    await userEvent.type(await screen.findByLabelText(/email verification code/i), '654321'); await userEvent.click(screen.getByRole('button', { name: 'Verify Email' }));
    expect(await screen.findByText(/your account is active/i)).toBeInTheDocument();
  });
  it('shows the contact-the-office message when the server rejects the registration', async () => {
    api.registerStudent.mockResolvedValue({ requestId: 'r1', status: 'PENDING_VERIFICATION', emailVerified: false, message: 'Code sent.' });
    api.verifyRegistration.mockRejectedValue(Object.assign(new Error('An account with these details already exists.'), { status: 422 }));
    setup(); await fill();
    await userEvent.type(await screen.findByLabelText(/email verification code/i), '654321'); await userEvent.click(screen.getByRole('button', { name: 'Verify Email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already exists/i);
  });
  it('disables Resend Email OTP during the 60 second cooldown and shows the countdown', async () => {
    api.registerStudent.mockResolvedValue({ requestId: 'r1', status: 'PENDING_VERIFICATION', emailVerified: false, message: 'Code sent.' });
    setup(); await fill();
    const resend = await screen.findByRole('button', { name: /resend email otp in \d+s/i }); expect(resend).toBeDisabled();
    expect(api.resendRegistrationOtp).not.toHaveBeenCalled();
  });
  it('resends the email code once the cooldown is over', async () => {
    api.registerStudent.mockResolvedValue({ requestId: 'r1', status: 'PENDING_VERIFICATION', emailVerified: false, resendCooldownSeconds: 0, otpExpiresInSeconds: 600, message: 'Code sent.' });
    api.resendRegistrationOtp.mockResolvedValue({ requestId: 'r1', resendCooldownSeconds: 60, otpExpiresInSeconds: 600, message: 'A new 6-digit verification code has been sent to your registered email address.' });
    setup(); await fill();
    const resend = await screen.findByRole('button', { name: 'Resend Email OTP' }); expect(resend).toBeEnabled();
    await userEvent.click(resend);
    expect(api.resendRegistrationOtp).toHaveBeenCalledWith('r1');
    expect(await screen.findByRole('status')).toHaveTextContent(/new 6-digit verification code/i);
    expect(await screen.findByRole('button', { name: /resend email otp in \d+s/i })).toBeDisabled();
  });
});
