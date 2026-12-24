import { smtpSettings } from '../config/email.config';
import { Permission, Role, rolePermissions } from '../config/permissions';
import { User } from '../models';
import { IUser } from '../models/User';
import mongoose from 'mongoose';
import { AppError } from '../types/common';
import { issuePasswordLink } from './passwordReset.service';
import PasswordReset from '../models/PasswordReset';
import { sendUserInviteEmail } from '../utils/emailService';
import { notifyUser } from '../utils/notificationService';
import logger from '../utils/logger';

export interface PaginatedUsers {
    users: IUser[];
    total: number;
    page: number;
    totalPages: number;
}

export interface CreateUserData {
    name: string;
    email: string;
    password?: string;
    role?: string;
    isActive?: boolean;
    phone?: string;
    department?: string;
    bio?: string;
    skills?: string[];
    emergencyContact?: string;
    city?: string;
    district?: string;
    address?: string;
    permissions?: string[];
    inviterName?: string;
}

export interface UpdateUserData {
    phone?: string;
    department?: string;
    bio?: string;
    skills?: string[];
    emergencyContact?: string;
    city?: string;
    district?: string;
    address?: string;
    name?: string;
    email?: string;
    password?: string;
    role?: string;
    isActive?: boolean;
    permissions?: string[];
}

class UserService {
    /**
     * List all users with pagination and filtering
     */
    async listUsers(
        page: number = 1,
        limit: number = 10,
        sort: string = '-createdAt',
        search?: string,
        role?: string,
        excludeRole?: string,
        isActive?: boolean
    ): Promise<PaginatedUsers> {
        const filters: mongoose.QueryFilter<IUser> = {};

        if (role) {
            filters.role = role as IUser['role'];
        } else if (excludeRole) {
            filters.role = { $ne: excludeRole } as unknown as IUser['role'];
        }

        if (typeof isActive === 'boolean') {
            filters.isActive = isActive;
        }

        if (search) {
            filters.$or = [
                { name: { $regex: search, $options: 'i' } },
                { email: { $regex: search, $options: 'i' } }
            ];
        }

        const skip = (page - 1) * limit;
        const sortOrder = sort.startsWith('-') ? -1 : 1;
        const sortField = sort.startsWith('-') ? sort.substring(1) : sort;

        const [users, total] = await Promise.all([
            User.find(filters)
                .select('-password -__v')
                .sort({ [sortField]: sortOrder as 1 | -1 })
                .skip(skip)
                .limit(limit)
                .lean() as unknown as IUser[],
            User.countDocuments(filters)
        ]);

        return {
            users,
            total,
            page,
            totalPages: Math.ceil(total / limit)
        };
    }

    /**
     * Get user by ID
     */
    async getUserById(id: string): Promise<IUser | null> {
        if (!mongoose.Types.ObjectId.isValid(id)) {
            throw new AppError('Geçersiz kullanıcı ID', 400);
        }
        const user = await User.findById(id).select('-password -__v').lean() as unknown as IUser;
        if (!user) throw new AppError('Kullanıcı bulunamadı', 404);

        return user;
    }

    /**
     * Create new user
     */
    async createUser(data: CreateUserData): Promise<IUser> {
        // Validate required fields
        if (!data.name || !data.email || !data.password) {
            throw new AppError('İsim, email ve şifre gereklidir', 400);
        }

        // Check duplicate email
        const existingUser = await User.findOne({ email: data.email });
        if (existingUser) {
            throw new AppError('Bu email adresi zaten kullanılıyor', 400);
        }

        const user = await User.create({
            name: data.name,
            email: data.email,
            password: data.password,
            role: (data.role || 'TEKNISYEN') as IUser['role'],
            isActive: data.isActive ?? true,
            phone: data.phone,
            department: data.department,
            bio: data.bio,
            skills: data.skills,
            emergencyContact: data.emergencyContact,
            city: data.city,
            district: data.district,
            address: data.address,
            permissions: data.permissions || [],
        });

        const inviterName = data.inviterName || 'Sistem';
        if (user.isActive && smtpSettings()) {
            try {
                const { url, tokenHash } = await issuePasswordLink(user._id);
                let sent = false;
                try {
                    sent = await sendUserInviteEmail(user.email, user.name, inviterName, user.role, url);
                } finally {
                    if (!sent) await PasswordReset.deleteOne({ userId: user._id, tokenHash });
                }
            } catch {
                logger.warn('Kullanıcı oluşturuldu ancak davet iletilemedi', { userId: user._id });
            }
        }

        try {
            await notifyUser(
                user._id,
                'USER_INVITED',
                'SK Production\'a Hoş Geldiniz!',
                `${inviterName} sizi SK Production sistemine ${user.role} rolü ile ekledi.`,
                { role: user.role },
                false
            );
        } catch (err: unknown) {
            logger.error('Hoş geldin bildirimi gönderme hatası:', err);
        }

        return user;
    }

    /**
     * Update user
     */
    async updateUser(id: string, data: UpdateUserData): Promise<IUser> {
        if (!mongoose.Types.ObjectId.isValid(id)) {
            throw new AppError('Geçersiz kullanıcı ID', 400);
        }

        const user = await User.findById(id);
        if (!user) {
            throw new AppError('Kullanıcı bulunamadı', 404);
        }

        if (data.department !== undefined) user.department = data.department;
        if (data.bio !== undefined) user.bio = data.bio;
        if (data.skills !== undefined) user.skills = data.skills;
        if (data.emergencyContact !== undefined) user.emergencyContact = data.emergencyContact;
        if (data.city !== undefined) user.city = data.city;
        if (data.district !== undefined) user.district = data.district;
        if (data.phone !== undefined) user.phone = data.phone;
        if (data.address !== undefined) user.address = data.address;
        if (data.name) user.name = data.name;
        if (data.email) user.email = data.email;
        if (data.role && data.role !== user.role) {
            // Legacy accounts may have every permission from the previous role stored as a grant.
            if (data.permissions === undefined) {
                const defaults = rolePermissions[user.role as Role] || [];
                user.permissions = (user.permissions || []).filter(value => !defaults.includes(value as Permission));
            }
            user.role = data.role as IUser['role'];
        }
        if (data.isActive !== undefined) user.isActive = data.isActive;
        if (data.permissions !== undefined) user.permissions = data.permissions;

        if (data.password && data.password.trim().length > 0) {
            if (data.password.length < 6) {
                throw new AppError('Şifre en az 6 karakter olmalıdır', 400);
            }
            user.password = data.password;
        }

        await user.save();
        return user;
    }

    /**
     * Delete user
     */
    async deleteUser(id: string, requestUserId?: string): Promise<void> {
        if (!mongoose.Types.ObjectId.isValid(id)) {
            throw new AppError('Geçersiz kullanıcı ID', 400);
        }

        if (requestUserId && requestUserId === id) {
            throw new AppError('Kendi hesabınızı silemezsiniz', 400);
        }

        const user = await User.findByIdAndDelete(id);
        if (!user) {
            throw new AppError('Kullanıcı bulunamadı', 404);
        }
    }
}

export default new UserService();
