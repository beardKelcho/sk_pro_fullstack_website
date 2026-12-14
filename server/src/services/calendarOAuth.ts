import { randomUUID } from 'node:crypto';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../utils/authTokens';
import { buildClientUrl } from '../config/clientOrigins';
import { AppError } from '../types/common';

export type Provider = 'google' | 'outlook';
const audience = 'skpro-calendar-settings';

export function calendarConfig(provider: Provider) {
  const prefix = provider.toUpperCase();
  const clientId = process.env[`${prefix}_CLIENT_ID`];
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`];
  if (!clientId || !clientSecret) throw new AppError(`${provider === 'google' ? 'Google' : 'Outlook'} takvim bağlantısı yapılandırılmamış.`, 503);
  const redirectUri = process.env[`${prefix}_REDIRECT_URI`] || buildClientUrl('/admin/calendar/settings/');
  const tenant = encodeURIComponent(process.env.OUTLOOK_TENANT_ID || 'common');
  const base = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`;
  return {
    clientId, clientSecret, redirectUri,
    scope: provider === 'google' ? 'https://www.googleapis.com/auth/calendar.events' : 'offline_access Calendars.ReadWrite',
    authorize: provider === 'google' ? 'https://accounts.google.com/o/oauth2/v2/auth' : `${base}/authorize`,
    token: provider === 'google' ? 'https://oauth2.googleapis.com/token' : `${base}/token`,
  };
}

export function calendarAuthUrl(provider: Provider, userId: string) {
  const config = calendarConfig(provider);
  const state = jwt.sign({ provider }, JWT_SECRET + ':calendar', {
    algorithm: 'HS256', audience, subject: userId, expiresIn: '10m', jwtid: randomUUID(),
  });
  const query = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code', scope: config.scope, state,
  });
  if (provider === 'google') {
    query.set('access_type', 'offline');
    query.set('prompt', 'consent');
  } else query.set('response_mode', 'query');
  return { url: `${config.authorize}?${query}`, state };
}

export function validCalendarState(state: unknown, provider: Provider, userId: string) {
  if (typeof state !== 'string') return false;
  try {
    const claims = jwt.verify(state, JWT_SECRET + ':calendar', { algorithms: ['HS256'], audience, subject: userId });
    return typeof claims !== 'string' && claims.provider === provider;
  } catch {
    return false;
  }
}

export async function exchangeCalendarToken(provider: Provider, grant: { code: string } | { refresh: string }) {
  const config = calendarConfig(provider);
  const params = new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret });
  if ('code' in grant) {
    params.set('code', grant.code);
    params.set('grant_type', 'authorization_code');
    params.set('redirect_uri', config.redirectUri);
  } else {
    params.set('refresh_token', grant.refresh);
    params.set('grant_type', 'refresh_token');
  }
  if (provider === 'outlook') params.set('scope', config.scope);
  const { data } = await axios.post<{ access_token?: string; refresh_token?: string; expires_in?: number }>(
    config.token, params.toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 15000 }
  );
  if (!data.access_token) throw new AppError('Takvim erişimi doğrulanamadı', 502);
  return {
    accessToken: data.access_token, expiryDate: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    ...(data.refresh_token ? { refreshToken: data.refresh_token } : {}),
  };
}
