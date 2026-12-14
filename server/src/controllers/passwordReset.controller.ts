import { Request, Response } from 'express';
import * as service from '../services/passwordReset.service';
import { AppError } from '../types/common';
import logger from '../utils/logger';

export const forgotPassword = async (req: Request, res: Response) => {
  try {
    await service.requestPasswordReset(req.body.email);
    return res.json({ success: true, message: 'Bu e-posta ile aktif bir hesap varsa sıfırlama bağlantısı gönderilecektir.' });
  } catch (error) {
    logger.error('Şifre sıfırlama isteği başarısız');
    return res.status(error instanceof AppError ? error.statusCode : 500).json({ success: false, message: error instanceof AppError ? error.message : 'İşlem tamamlanamadı' });
  }
};
export const resetPassword = async (req: Request, res: Response) => {
  try {
    await service.resetPassword(req.body.token, req.body.password);
    return res.json({ success: true, message: 'Şifreniz yenilendi. Yeniden giriş yapabilirsiniz.' });
  } catch (error) {
    return res.status(error instanceof AppError ? error.statusCode : 500).json({ success: false, message: error instanceof AppError ? error.message : 'Şifre yenilenemedi' });
  }
};
