import { smtpSettings } from '../config/email.config';
import { randomBytes, createHash } from 'crypto';
import mongoose from 'mongoose';
import User from '../models/User';
import PasswordReset from '../models/PasswordReset';
import { Session } from '../models/Session';
import { AppError } from '../types/common';
import { buildClientUrl } from '../config/clientOrigins';
import { sendEmail } from '../utils/emailService';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
export async function issuePasswordLink(userId: mongoose.Types.ObjectId) {
  const token = randomBytes(32).toString('hex');
  const tokenHash = hash(token);
  const url = buildClientUrl(`/admin/reset-password?token=${token}`, 'Şifre sıfırlama');
  await PasswordReset.findOneAndUpdate({ userId }, {
    tokenHash, expiresAt: new Date(Date.now() + 30 * 60 * 1000),
  }, { upsert: true, runValidators: true });
  return { url, tokenHash };
}

export async function requestPasswordReset(email: string) {
  if (!smtpSettings()) {
    throw new AppError('E-posta servisi şu an kullanılamıyor. Lütfen yöneticiyle iletişime geçin.', 503);
  }
  const user = await User.findOne({ email: email.trim().toLowerCase(), isActive: true });
  if (!user) return; // Same public response for known/unknown accounts.
  const { url, tokenHash } = await issuePasswordLink(user._id);
  const delivered = await sendEmail(user.email, 'SK Production — Şifre sıfırlama',
    `<p>Şifrenizi yenilemek için <a href="${url}">bu bağlantıyı açın</a>.</p><p>Bağlantı 30 dakika geçerlidir ve bir kez kullanılabilir. Bu isteği siz yapmadıysanız bu mesajı yok sayın.</p>`);
  if (!delivered) await PasswordReset.deleteOne({ userId: user._id, tokenHash });
}

export async function resetPassword(token: string, password: string) {
  if (!/^[a-f0-9]{64}$/.test(token) || password.length < 6 || password.length > 128) {
    throw new AppError('Geçersiz bağlantı veya şifre', 400);
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const reset = await PasswordReset.findOneAndDelete({ tokenHash: hash(token), expiresAt: { $gt: new Date() } }, { session });
      if (!reset) throw new AppError('Şifre sıfırlama bağlantısı geçersiz veya süresi dolmuş', 400);
      const user = await User.findOne({ _id: reset.userId, isActive: true }).session(session);
      if (!user) throw new AppError('Şifre sıfırlama bağlantısı geçersiz', 400);
      user.password = password;
      user.pendingTwoFAChallenge = undefined;
      await user.save({ session });
      await Session.updateMany({ userId: user._id }, { $set: { isActive: false } }, { session });
    });
  } finally { await session.endSession(); }
}
