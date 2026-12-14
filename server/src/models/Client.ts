import mongoose, { Schema, Document } from 'mongoose';

export interface IContact {
  name: string;
  phone: string;
  email: string;
  role: string;
}

export interface IClient extends Document {
  name: string;
  email: string;
  phone: string;
  company?: string;
  contactPerson?: string;
  industry?: string;
  status: string;
  notes?: string;
  taxNumber?: string;
  address?: string;
  contacts: IContact[];
  createdAt: Date;
  updatedAt: Date;
}

const ClientSchema: Schema = new Schema({
  name: { type: String },
  email: { type: String, unique: true },
  phone: { type: String },
  company: { type: String },
  address: { type: String },
  contactPerson: { type: String },
  industry: { type: String },
  status: { type: String, enum: ['Active', 'Inactive'], default: 'Active' },
  notes: { type: String },
  taxNumber: { type: String },
  taxOffice: { type: String },
  website: { type: String },
  city: { type: String },
  district: { type: String },
  country: { type: String },
  contacts: [{
    name: { type: String },
    phone: { type: String },
    email: { type: String },
    role: { type: String }
  }]
}, { timestamps: true, toJSON: { virtuals: true } });

export default mongoose.model<IClient>('Client', ClientSchema);