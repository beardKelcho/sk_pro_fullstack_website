import mongoose, { Document, Schema } from 'mongoose';

export interface IProject extends Document {
  name: string;
  description: string;
  notes?: string;
  startDate: Date;
  endDate?: Date;
  status: 'PLANNING' | 'PENDING_APPROVAL' | 'APPROVED' | 'ON_HOLD' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  location: string;
  client: mongoose.Types.ObjectId;
  team: mongoose.Types.ObjectId[];
  equipment: mongoose.Types.ObjectId[];
  budget?: number;
  manager?: mongoose.Types.ObjectId;
  contactPerson?: string; // Added
  contactEmail?: string; // Added
  contactPhone?: string; // Added
  googleCalendarEventId?: string; // Google Calendar Sync
  createdAt: Date;
  updatedAt: Date;
}

const ProjectSchema: Schema = new Schema(
  {
    name: {
      type: String,
      trim: true,
    },
    notes: { type: String, trim: true },
    description: {
      type: String,
      trim: true,
    },
    startDate: {
      type: Date,
    },
    endDate: {
      type: Date,
    },
    status: {
      type: String,
      enum: ['PLANNING', 'PENDING_APPROVAL', 'APPROVED', 'ON_HOLD', 'ACTIVE', 'COMPLETED', 'CANCELLED'],
      default: 'PENDING_APPROVAL',
    },
    location: {
      type: String,
      trim: true,
    },
    client: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Client',
    },
    budget: {
      type: Number,
    },
    manager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    contactPerson: { type: String },
    contactEmail: { type: String },
    contactPhone: { type: String },
    googleCalendarEventId: { type: String, index: true }, // Added for Sync
    team: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    }],
    equipment: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Equipment',
    }],
  },
  {
    timestamps: true,
  }
);

// Hooks removed and logic moved to controller


// Performance indexes
// Status ile filtreleme ve sıralama için
ProjectSchema.index({ status: 1, createdAt: -1 });
// Client ile filtreleme için
ProjectSchema.index({ client: 1, status: 1 });
// Tarih aralığı sorguları için
ProjectSchema.index({ startDate: 1, endDate: 1 });
// Arama için text index (name, description, location)
ProjectSchema.index({ name: 'text', description: 'text', location: 'text' });
// Team member ile filtreleme için
ProjectSchema.index({ team: 1 });
// Equipment ile filtreleme için
ProjectSchema.index({ equipment: 1 });

export default mongoose.model<IProject>('Project', ProjectSchema); 