import mongoose from 'mongoose';
import { Request, Response } from 'express';
import axios from 'axios';
import { User } from '../../models';
import CalendarEventLink from '../../models/CalendarEventLink';
import PasswordReset from '../../models/PasswordReset';
import { googleCallback, outlookCallback, getCalendarStatus } from '../../controllers/calendar.controller';
import { calendarAuthUrl } from '../../services/calendarOAuth';
import calendarSync from '../../services/calendarSync.service';
import userService from '../../services/user.service';
import { resetPassword } from '../../services/passwordReset.service';
import { sendEmail } from '../../utils/emailService';

jest.mock('axios');
jest.mock('../../utils/notificationService', () => ({ notifyUser: jest.fn() }));
const mockMail = jest.fn();
jest.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: mockMail }) }));

const post = axios.post as jest.Mock;
const res = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
const member = (name: string) => User.create({ name, email: name + '@example.com', role: 'TEKNISYEN', password: 'TestOnly!963', isActive: true });
const saved = { ...process.env };

beforeEach(() => {
  jest.resetAllMocks();
  for (const prefix of ['GOOGLE', 'OUTLOOK']) {
    process.env[prefix + '_CLIENT_ID'] = 'test-id';
    process.env[prefix + '_CLIENT_SECRET'] = 'test-secret';
    process.env[prefix + '_REDIRECT_URI'] = 'http://localhost:3000/admin/calendar/settings/';
  }
  process.env.SMTP_USER = 'smtp@example.com';
  process.env.SMTP_PASSWORD = 'mock';
});
afterEach(() => { process.env = { ...saved }; });

test.each(['google', 'outlook'] as const)('%s callback validates owner, preserves refresh token and updates status', async provider => {
  const user = await member('test');
  const field = provider + 'Tokens';
  await User.updateOne({ _id: user._id }, { $set: { [field + '.refreshToken']: 'prior' } });
  const { url, state } = calendarAuthUrl(provider, String(user._id));
  expect(new URL(url).searchParams.get('state')).toBe(state);
  const callback = provider === 'google' ? googleCallback : outlookCallback;
  const response = res();
  const invoke = (id: string) => callback({ user: { id }, body: { code: 'example', state } } as unknown as Request, response as unknown as Response);
  await invoke(String(new mongoose.Types.ObjectId()));
  expect(response.status).toHaveBeenCalledWith(403);
  expect(post).not.toHaveBeenCalled();
  post.mockResolvedValueOnce({ data: { access_token: 'access', expires_in: 3600 } });
  await invoke(String(user._id));
  expect(response.json).toHaveBeenCalledWith({ success: true });
  expect(new URLSearchParams(post.mock.calls[0][1]).get('redirect_uri')).toBe(new URL(url).searchParams.get('redirect_uri'));
  const stored = await User.findById(user._id).select('+' + field + '.refreshToken').orFail();
  expect(stored.get(field + '.refreshToken')).toBe('prior');
  await getCalendarStatus({ user: { id: String(user._id) } } as unknown as Request, response as unknown as Response);
  expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ [provider + 'Connected']: true }));
});

test('calendar updates and deletes are per member and provider, including refreshed sessions', async () => {
  const a = await member('a');
  const b = await member('b');
  const tokens = { accessToken: 'current', expiryDate: Date.now() + 3600000 };
  await User.updateOne({ _id: a._id }, { googleTokens: tokens, outlookTokens: { accessToken: 'old', refreshToken: 'refresh', expiryDate: 1 } });
  await User.updateOne({ _id: b._id }, { googleTokens: tokens });
  const project = { _id: new mongoose.Types.ObjectId(), name: 'Test', team: [a._id, b._id], startDate: new Date() };
  post.mockImplementation(async (url: string, payload) => {
    if (url.endsWith('/token')) return { data: { access_token: 'new', refresh_token: 'rotated' } };
    expect(new Date(payload.end.dateTime).getTime()).toBeGreaterThan(new Date(payload.start.dateTime).getTime());
    return { data: { id: 'external-' + post.mock.calls.length } };
  });
  await calendarSync.syncProjectEvent(project);
  expect(await CalendarEventLink.countDocuments()).toBe(3);
  expect((await User.findById(a._id).select('+outlookTokens.refreshToken'))?.outlookTokens?.refreshToken).toBe('rotated');
  const removed = await CalendarEventLink.findOne({ user: b._id }).orFail();
  const changed = { ...project, team: [a._id], name: 'Yeni' };
  await calendarSync.syncProjectEvent(changed, true);
  expect(axios.delete).toHaveBeenCalledWith(expect.stringContaining(removed.eventId), expect.anything());
  expect(axios.patch).toHaveBeenCalledTimes(1);
  expect(axios.put).toHaveBeenCalledTimes(1);
  expect(await CalendarEventLink.countDocuments()).toBe(2);
  await calendarSync.deleteProjectEvent(changed);
  expect(axios.delete).toHaveBeenCalledTimes(3);
  expect(await CalendarEventLink.countDocuments()).toBe(0);
});

test('active account receives a single-use setup link, never the supplied password', async () => {
  mockMail.mockResolvedValue({ accepted: ['new@example.com'], rejected: [] });
  const password = 'Example!471';
  await userService.createUser({ name: 'Yeni', email: 'new@example.com', password, inviterName: '<İsim>' });
  const mail = mockMail.mock.calls[0][0];
  expect(JSON.stringify(mail)).not.toContain(password);
  expect(mail.html).not.toContain('<İsim>');
  const token = /token=([a-f0-9]{64})/.exec(mail.html)?.[1];
  if (!token) throw new Error('Davet bağlantısı yok');
  await resetPassword(token, 'NewSecret!498');
  await expect(resetPassword(token, 'Other!4382')).rejects.toThrow('geçersiz');
});

test('inactive accounts receive no invitation, SMTP rejection clears unused links and partial delivery is reported', async () => {
  await userService.createUser({ name: 'Pasif', email: 'inactive@example.com', password: 'TestOnly!123', isActive: false });
  expect(mockMail).not.toHaveBeenCalled();
  mockMail.mockResolvedValue({ accepted: [], rejected: ['new@example.com'] });
  await userService.createUser({ name: 'Yeni', email: 'new@example.com', password: 'TestOnly!123' });
  expect(mockMail).toHaveBeenCalledTimes(1);
  expect(await PasswordReset.countDocuments()).toBe(0);
  mockMail.mockResolvedValue({ accepted: ['a@example.com'], rejected: ['b@example.com'] });
  expect(await sendEmail(['a@example.com', 'b@example.com'], 'Raporum', 'Test')).toBe(false);
});
