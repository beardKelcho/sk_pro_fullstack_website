import mongoose, { Schema, Document } from 'mongoose';

export interface IEquipment extends Omit<Document, 'model'> {
  id?: string;
  name: string;
  category: mongoose.Types.ObjectId;
  location: mongoose.Types.ObjectId;
  trackingType: 'SERIALIZED' | 'BULK';
  serialNumber?: string;
  quantity: number;
  status: 'AVAILABLE' | 'IN_USE' | 'RETURN_PENDING' | 'MAINTENANCE' | 'RETIRED' | 'MISSING';
  notes?: string;
  brand?: string;
  model?: string;
  purchaseDate?: Date;
  criticalStockLevel: number;
  qrCode?: string;
  createdAt: Date;
  updatedAt: Date;
  currentProject?: mongoose.Types.ObjectId | null;
  currentCase?: mongoose.Types.ObjectId;
  sourceEquipment?: mongoose.Types.ObjectId;
  subComponents?: Array<{
    name: string;
    type: string;
    serialNumber?: string;
    specs?: string;
  }>;
}

const SubComponentSchema = new Schema({
  name: { type: String },
  type: { type: String }, // 'GPU', 'CPU', 'RAM', etc.
  serialNumber: { type: String, trim: true },
  specs: { type: String, trim: true }
}, { _id: false });

const EquipmentSchema: Schema = new Schema(
  {
    name: {
      type: String,
      trim: true,
    },
    subComponents: [SubComponentSchema],
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      index: true,
    },
    location: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      index: true,
    },
    currentProject: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      default: null,
      index: true,
    },
    currentCase: { type: mongoose.Schema.Types.ObjectId, ref: 'Case' },
    sourceEquipment: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipment', index: true },
    trackingType: {
      type: String,
      enum: ['SERIALIZED', 'BULK'],
      default: 'BULK',
    },
    serialNumber: {
      type: String,
      trim: true,
      unique: true,
      sparse: true, // Sadece dolu olanlar unique olsun
    },
    quantity: {
      type: Number,
      default: 1,
      min: 0,
      validate: { validator: Number.isSafeInteger, message: 'Miktar tam sayı olmalıdır' },
    },
    status: {
      type: String,
      enum: ['AVAILABLE', 'IN_USE', 'RETURN_PENDING', 'MAINTENANCE', 'RETIRED', 'MISSING'],
      default: 'AVAILABLE',
      index: true,
    },
    notes: { type: String },
    brand: {
      type: String,
      trim: true,
    },
    model: {
      type: String,
      trim: true,
    },
    purchaseDate: {
      type: Date,
    },
    criticalStockLevel: {
      type: Number,
      default: 0,
    },
    qrCode: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// Virtuals
EquipmentSchema.virtual('history', {
  ref: 'InventoryLog',
  localField: '_id',
  foreignField: 'equipment',
});

// Arama İndeksleri
EquipmentSchema.index({ name: 'text', brand: 'text', model: 'text', serialNumber: 'text', qrCode: 'text' });
EquipmentSchema.index({ trackingType: 1 });

export default mongoose.model<IEquipment>('Equipment', EquipmentSchema);
