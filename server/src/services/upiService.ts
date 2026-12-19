import { UserUpi } from '../models/UserUpi.js';
import { WithdrawalRequest } from '../models/WithdrawalRequest.js';
import { ApiError } from '../utils/apiError.js';

const UPI_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

export function sanitizeUpi(account: InstanceType<typeof UserUpi>) {
  return {
    id: account._id,
    upiId: account.upiId,
    accountHolderName: account.accountHolderName,
    isPrimary: account.isPrimary,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

export async function addUpiAccount(
  userId: string,
  data: { upiId: string; accountHolderName?: string; isPrimary?: boolean }
) {
  const upiId = data.upiId.trim().toLowerCase();
  if (!UPI_REGEX.test(upiId)) throw ApiError.badRequest('Invalid UPI ID');

  const exists = await UserUpi.findOne({ userId, upiId });
  if (exists) throw ApiError.badRequest('This UPI ID is already saved');

  const count = await UserUpi.countDocuments({ userId });
  const isPrimary = data.isPrimary || count === 0;
  if (isPrimary) {
    await UserUpi.updateMany({ userId }, { $set: { isPrimary: false } });
  }

  const account = await UserUpi.create({
    userId,
    upiId,
    accountHolderName: data.accountHolderName?.trim() || undefined,
    isPrimary,
  });
  return sanitizeUpi(account);
}

export async function listUpiAccounts(userId: string) {
  const accounts = await UserUpi.find({ userId }).sort({ isPrimary: -1, createdAt: -1 });
  return accounts.map(sanitizeUpi);
}

export async function deleteUpiAccount(userId: string, id: string) {
  const account = await UserUpi.findOne({ _id: id, userId });
  if (!account) throw ApiError.notFound('UPI ID not found');

  const pending = await WithdrawalRequest.exists({
    userId,
    destinationUpi: account.upiId,
    status: { $in: ['pending', 'approved', 'processing'] },
  });
  if (pending) throw ApiError.badRequest('Cannot remove UPI linked to a pending payout');

  await account.deleteOne();
  if (account.isPrimary) {
    const next = await UserUpi.findOne({ userId }).sort({ createdAt: -1 });
    if (next) {
      next.isPrimary = true;
      await next.save();
    }
  }
  return { deleted: true };
}
