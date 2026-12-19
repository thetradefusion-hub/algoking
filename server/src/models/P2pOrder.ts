import mongoose, { Schema, type Document, type Types } from 'mongoose';

export type P2pSide = 'buy' | 'sell';
export type P2pStatus = 'pending' | 'completed' | 'rejected' | 'cancelled';

export interface IP2pOrder extends Document {
  orderId: string;
  userId: Types.ObjectId;
  side: P2pSide;
  usdtAmount: number;
  price: number;
  feePercent: number;
  feeInr: number;
  inrAmount: number;
  status: P2pStatus;
  paymentProof?: string;
  userNote?: string;
  payoutType?: 'bank' | 'upi';
  payoutSnapshot?: Record<string, unknown>;
  merchantSnapshot?: Record<string, unknown>;
  processedBy?: Types.ObjectId;
  rejectionReason?: string;
  idempotencyKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

const p2pOrderSchema = new Schema<IP2pOrder>(
  {
    orderId: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    side: { type: String, enum: ['buy', 'sell'], required: true, index: true },
    usdtAmount: { type: Number, required: true, min: 0 },
    price: { type: Number, required: true, min: 0 },
    feePercent: { type: Number, required: true, default: 0 },
    feeInr: { type: Number, required: true, default: 0 },
    inrAmount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['pending', 'completed', 'rejected', 'cancelled'],
      default: 'pending',
      index: true,
    },
    paymentProof: { type: String },
    userNote: { type: String },
    payoutType: { type: String, enum: ['bank', 'upi'] },
    payoutSnapshot: { type: Schema.Types.Mixed },
    merchantSnapshot: { type: Schema.Types.Mixed },
    processedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    rejectionReason: { type: String },
    idempotencyKey: { type: String },
  },
  { timestamps: true }
);

p2pOrderSchema.index({ userId: 1, createdAt: -1 });
p2pOrderSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export const P2pOrder = mongoose.model<IP2pOrder>('P2pOrder', p2pOrderSchema);
