import { smtpSettings } from '../../config/email.config';

const base = { SMTP_HOST: 'mail.example.test', SMTP_USER: 'user@example.test' };

test('both SMTP password names work and the explicit SMTP_PASSWORD wins', () => {
  expect(smtpSettings(base)).toBeNull();
  expect(smtpSettings({ ...base, SMTP_PASS: 'legacy' })?.auth.pass).toBe('legacy');
  expect(smtpSettings({ ...base, SMTP_PASSWORD: 'current', SMTP_PASS: 'legacy' })?.auth.pass).toBe('current');
  expect(smtpSettings({ ...base, SMTP_PASS: 'legacy', SMTP_PORT: '465' })?.secure).toBe(true);
});

test('staging cannot send mail using a shared account', () => {
  expect(smtpSettings({ ...base, APP_ENV: 'staging', SMTP_PASS: 'legacy' })).toBeNull();
});
