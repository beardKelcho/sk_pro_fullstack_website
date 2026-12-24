import { createServer } from 'node:net';
import { once } from 'node:events';
import { sendEmail } from '../../utils/emailService';

// Local, non-forwarding SMTP sink. Exercise Nodemailer and MIME encoding, not a provider account.
test('SMTP sends a real attachment and reports partial recipient rejection', async () => {
  const messages: string[] = [];
  const server = createServer(socket => {
    let buffer = '';
    let collecting = false;
    let body = '';
    socket.setTimeout(5000, () => socket.destroy());
    socket.setEncoding('utf8');
    socket.write('220 localhost ESMTP\r\n');
    socket.on('data', chunk => {
      buffer += chunk;
      while (buffer.includes('\r\n')) {
        const end = buffer.indexOf('\r\n');
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (collecting && line !== '.') {
          body += line + '\r\n';
          continue;
        }
        if (collecting) {
          messages.push(body);
          collecting = false;
          body = '';
          socket.write('250 accepted\r\n');
        } else if (line.startsWith('EHLO')) socket.write('250-localhost\r\n250 AUTH PLAIN\r\n');
        else if (line.startsWith('AUTH PLAIN')) socket.write('235 OK\r\n');
        else if (line.startsWith('RCPT TO:') && line.includes('reject@example.com')) socket.write('550 unknown mailbox\r\n');
        else if (line === 'DATA') {
          collecting = true;
          socket.write('354 send data\r\n');
        } else if (line === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('250 OK\r\n');
      }
    });
  });
  const env = { ...process.env };
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Local SMTP port unavailable');
    Object.assign(process.env, {
      SMTP_HOST: '127.0.0.1', SMTP_PORT: String(address.port), SMTP_SECURE: 'false',
      SMTP_USER: 'sender@example.com', SMTP_PASSWORD: 'local-test-only',
    });
    const attachment = { filename: 'stok.csv', content: Buffer.from('Ürün,Adet\nKamera,2'), contentType: 'text/csv' };
    expect(await sendEmail('reader@example.com', 'Stok', '<p>Rapor</p>', undefined, [attachment])).toBe(true);
    expect(messages[0]).toContain('stok.csv');
    expect(messages[0]).toContain(attachment.content.toString('base64'));
    expect(await sendEmail(['reader@example.com', 'reject@example.com'], 'Stok', 'Test')).toBe(false);
    delete process.env.SMTP_PASSWORD;
    process.env.SMTP_PASS = 'local-test-only';
    expect(await sendEmail('reader@example.com', 'İkinci', 'Eski ayar')).toBe(true);
    expect(messages).toHaveLength(3);
  } finally {
    process.env = env;
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}, 15000);
