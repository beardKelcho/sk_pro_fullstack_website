import mongoose, { Schema } from 'mongoose';

// Only events created by this application are eligible for automatic removal.
const linkSchema = new Schema({
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  provider: { type: String, enum: ['google', 'outlook'] as const, required: true },
  eventId: { type: String, required: true },
}, { timestamps: true });
linkSchema.index({ project: 1, user: 1, provider: 1 }, { unique: true });
export default mongoose.model('CalendarEventLink', linkSchema);
