import mongoose, { Document, Schema } from 'mongoose';

export interface IPushSubscription extends Document {
  userId: mongoose.Types.ObjectId;
  endpoint: string;
  type: 'web' | 'expo';
  keys: {
    p256dh: string;
    auth: string;
  };
  userAgent?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PushSubscriptionSchema: Schema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Kullanıcı ID gereklidir'],
      index: true,
    },
    endpoint: {
      type: String,
      required: [true, 'Endpoint gereklidir'],
      unique: true,
      trim: true,
    },
    type: { type: String, enum: ['web', 'expo'], default: 'web' },
    keys: {
      p256dh: {
        type: String,
        required: function(this: IPushSubscription) { return this.type !== 'expo'; },
      },
      auth: {
        type: String,
        required: function(this: IPushSubscription) { return this.type !== 'expo'; },
      },
    },
    userAgent: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
PushSubscriptionSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.model<IPushSubscription>('PushSubscription', PushSubscriptionSchema);

