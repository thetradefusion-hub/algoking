import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IUserUpi extends Document {
  userId: Types.ObjectId;
  upiId: string;
  accountHolderName?: string;
  isPrimary: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const userUpiSchema = new Schema<IUserUpi>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    upiId: { type: String, required: true, trim: true, lowercase: true },
    accountHolderName: { type: String, trim: true },
    isPrimary: { type: Boolean, default: false },
  },
  { timestamps: true }
);

userUpiSchema.index({ userId: 1, upiId: 1 }, { unique: true });
userUpiSchema.index({ userId: 1, isPrimary: -1 });

export const UserUpi = mongoose.model<IUserUpi>('UserUpi', userUpiSchema);
