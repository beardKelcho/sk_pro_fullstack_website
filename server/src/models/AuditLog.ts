import mongoose, { Document, Schema } from 'mongoose';

export interface IAuditLog extends Document {
  user?: mongoose.Types.ObjectId | null; // User ID who performed the action (null for system actions)
  action: string; // CREATE, UPDATE, DELETE, VIEW, etc.
  resource: string; // Equipment, Project, Task, User, etc.
  resourceId?: mongoose.Types.ObjectId; // ID of the affected resource
  changes?: {
    field: string;
    oldValue: unknown;
    newValue: unknown;
  }[]; // Detailed changes for UPDATE actions
  metadata?: {
    ipAddress?: string;
    userAgent?: string;
    method?: string; // HTTP method
    endpoint?: string; // API endpoint
    [key: string]: unknown;
  };
  createdAt: Date;
}

const AuditLogSchema: Schema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false, // System actions için null olabilir
    },
    action: {
      type: String,
      required: true,
      enum: ['CREATE', 'UPDATE', 'DELETE', 'VIEW', 'EXPORT', 'IMPORT', 'LOGIN', 'LOGOUT', 'PERMISSION_CHANGE'],
    },
    resource: {
      type: String,
      required: true,
      enum: ['Equipment', 'Project', 'Task', 'User', 'Client', 'Maintenance', 'SiteImage', 'SiteContent', 'QRCode', 'Notification', 'System', 'PushSubscription', 'NotificationSettings', 'Widget', 'Session', 'SavedSearch', 'ReportSchedule'],
    },
    resourceId: {
      type: Schema.Types.ObjectId,
      required: function (this: IAuditLog) { return !this.metadata?.scope; },
    },
    changes: [{
      field: String,
      oldValue: Schema.Types.Mixed,
      newValue: Schema.Types.Mixed,
    }],
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for efficient querying
AuditLogSchema.index({ user: 1, createdAt: -1 });
AuditLogSchema.index({ resource: 1, resourceId: 1, createdAt: -1 });
AuditLogSchema.index({ action: 1, createdAt: -1 });
AuditLogSchema.index({ createdAt: -1 }); // For time-based queries

export default mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);

