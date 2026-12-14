import mongoose, { Schema } from 'mongoose';

// Yalnızca dosya yöneticisinden yüklenen nesneler. Galeri kendi kayıtlarını tutar.
const managedUploadSchema = new Schema({
    provider: { type: String, required: true, enum: ['cloudinary', 's3'] },
    folder: { type: String, required: true },
    path: { type: String, required: true },
    filename: { type: String, required: true },
    originalName: { type: String, required: true },
    url: { type: String, required: true },
    size: { type: Number, required: true },
    mimetype: { type: String, required: true },
    resourceType: { type: String, enum: ['image', 'video', 'raw'], required: true },
}, { timestamps: true });

managedUploadSchema.index({ provider: 1, path: 1 }, { unique: true });
managedUploadSchema.index({ provider: 1, folder: 1, createdAt: -1 });

export default mongoose.model('ManagedUpload', managedUploadSchema);
