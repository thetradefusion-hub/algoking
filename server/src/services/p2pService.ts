import mongoose from 'mongoose';
import { P2pOrder, type P2pSide } from '../models/P2pOrder.js';
import { BankAccount } from '../models/BankAccount.js';
import { UserUpi } from '../models/UserUpi.js';
import { Notification } from '../models/Notification.js';
import { ApiError } from '../utils/apiError.js';
import { generateP2pOrderId } from '../utils/ids.js';
import { decryptSensitive } from '../utils/crypto.js';
import { getSetting, setSetting } from './settingsService.js';
import { applyLedgerEntry, ensureUserWallets } from './walletService.js';

export type P2pConfig = {
  enabled: boolean;
  buyPrice: number;
  sellPrice: number;
  minUsdt: number;
  maxUsdt: number;
  feePercent: number;
  merchantName: string;
  upiId: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
  buyInstructions: string;
  sellInstructions: string;
};

function roundInr(value: number) {
  return Number(Number(value || 0).toFixed(2));
}

function roundUsdt(value: number) {
  return Number(Number(value || 0).toFixed(6));
}

function asNumber(value: unknown, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export async function getP2pConfig(): Promise<P2pConfig> {
  const [
    enabled,
    buyPrice,
    sellPrice,
    minUsdt,
    maxUsdt,
    feePercent,
    merchantName,
    upiId,
    bankName,
    accountHolder,
    accountNumber,
    ifsc,
    buyInstructions,
    sellInstructions,
  ] = await Promise.all([
    getSetting<boolean>('p2pEnabled', true),
    getSetting<number>('p2pBuyPrice', 91),
    getSetting<number>('p2pSellPrice', 89),
    getSetting<number>('p2pMinUsdt', 10),
    getSetting<number>('p2pMaxUsdt', 5000),
    getSetting<number>('p2pFeePercent', 0),
    getSetting<string>('p2pMerchantName', 'AlgoKing P2P'),
    getSetting<string>('p2pUpiId', ''),
    getSetting<string>('p2pBankName', ''),
    getSetting<string>('p2pAccountHolder', ''),
    getSetting<string>('p2pAccountNumber', ''),
    getSetting<string>('p2pIfsc', ''),
    getSetting<string>(
      'p2pBuyInstructions',
      'Pay the exact INR amount to the merchant UPI or bank, then submit your UTR.'
    ),
    getSetting<string>(
      'p2pSellInstructions',
      'USDT is locked on submit. INR is paid to your saved bank or UPI after admin approval.'
    ),
  ]);

  return {
    enabled: enabled !== false,
    buyPrice: asNumber(buyPrice, 91) > 0 ? asNumber(buyPrice, 91) : 91,
    sellPrice: asNumber(sellPrice, 89) > 0 ? asNumber(sellPrice, 89) : 89,
    minUsdt: Math.max(asNumber(minUsdt, 10), 0),
    maxUsdt: Math.max(asNumber(maxUsdt, 5000), 0),
    feePercent: Math.max(asNumber(feePercent, 0), 0),
    merchantName: String(merchantName || 'AlgoKing P2P'),
    upiId: String(upiId || ''),
    bankName: String(bankName || ''),
    accountHolder: String(accountHolder || ''),
    accountNumber: String(accountNumber || ''),
    ifsc: String(ifsc || ''),
    buyInstructions: String(buyInstructions || ''),
    sellInstructions: String(sellInstructions || ''),
  };
}

export async function updateP2pConfig(input: Partial<P2pConfig>, adminId: string) {
  const current = await getP2pConfig();
  const next: P2pConfig = {
    ...current,
    ...input,
    enabled: input.enabled ?? current.enabled,
    buyPrice: input.buyPrice != null ? asNumber(input.buyPrice, current.buyPrice) : current.buyPrice,
    sellPrice: input.sellPrice != null ? asNumber(input.sellPrice, current.sellPrice) : current.sellPrice,
    minUsdt: input.minUsdt != null ? asNumber(input.minUsdt, current.minUsdt) : current.minUsdt,
    maxUsdt: input.maxUsdt != null ? asNumber(input.maxUsdt, current.maxUsdt) : current.maxUsdt,
    feePercent: input.feePercent != null ? asNumber(input.feePercent, current.feePercent) : current.feePercent,
    merchantName: input.merchantName != null ? String(input.merchantName).trim() : current.merchantName,
    upiId: input.upiId != null ? String(input.upiId).trim() : current.upiId,
    bankName: input.bankName != null ? String(input.bankName).trim() : current.bankName,
    accountHolder: input.accountHolder != null ? String(input.accountHolder).trim() : current.accountHolder,
    accountNumber: input.accountNumber != null ? String(input.accountNumber).trim() : current.accountNumber,
    ifsc: input.ifsc != null ? String(input.ifsc).trim().toUpperCase() : current.ifsc,
    buyInstructions: input.buyInstructions != null ? String(input.buyInstructions) : current.buyInstructions,
    sellInstructions: input.sellInstructions != null ? String(input.sellInstructions) : current.sellInstructions,
  };

  if (!(next.buyPrice > 0) || !(next.sellPrice > 0)) {
    throw ApiError.badRequest('Buy and sell prices must be greater than 0');
  }
  if (next.minUsdt < 0 || next.maxUsdt <= 0 || next.minUsdt > next.maxUsdt) {
    throw ApiError.badRequest('Enter a valid USDT min/max range');
  }
  if (next.feePercent < 0 || next.feePercent > 20) {
    throw ApiError.badRequest('Fee percent must be between 0 and 20');
  }

  const entries: Array<[string, unknown]> = [
    ['p2pEnabled', next.enabled],
    ['p2pBuyPrice', next.buyPrice],
    ['p2pSellPrice', next.sellPrice],
    ['p2pMinUsdt', next.minUsdt],
    ['p2pMaxUsdt', next.maxUsdt],
    ['p2pFeePercent', next.feePercent],
    ['p2pMerchantName', next.merchantName],
    ['p2pUpiId', next.upiId],
    ['p2pBankName', next.bankName],
    ['p2pAccountHolder', next.accountHolder],
    ['p2pAccountNumber', next.accountNumber],
    ['p2pIfsc', next.ifsc],
    ['p2pBuyInstructions', next.buyInstructions],
    ['p2pSellInstructions', next.sellInstructions],
  ];

  for (const [key, value] of entries) {
    await setSetting(key, value, adminId, 'p2p');
  }
  return next;
}

function quote(side: P2pSide, usdtAmount: number, config: P2pConfig) {
  const price = side === 'buy' ? config.buyPrice : config.sellPrice;
  const gross = roundInr(usdtAmount * price);
  const feeInr = roundInr((gross * config.feePercent) / 100);
  const inrAmount = side === 'buy' ? roundInr(gross + feeInr) : roundInr(gross - feeInr);
  return { price, feeInr, inrAmount, gross };
}

function merchantSnapshot(config: P2pConfig) {
  return {
    merchantName: config.merchantName,
    upiId: config.upiId,
    bankName: config.bankName,
    accountHolder: config.accountHolder,
    accountNumber: config.accountNumber,
    ifsc: config.ifsc,
  };
}

function stripPayout(snapshot?: Record<string, unknown> | null, revealAccount = false) {
  if (!snapshot) return snapshot;
  const { accountNumberEncrypted, ...rest } = snapshot;
  if (revealAccount && typeof accountNumberEncrypted === 'string') {
    try {
      return { ...rest, accountNumber: decryptSensitive(accountNumberEncrypted) };
    } catch {
      return rest;
    }
  }
  return rest;
}

function serializeOrder(order: Record<string, unknown>, opts?: { admin?: boolean }) {
  const user = order.userId && typeof order.userId === 'object' ? (order.userId as Record<string, unknown>) : null;
  return {
    ...order,
    userId: user
      ? {
          _id: user._id,
          fullName: user.fullName,
          email: user.email,
          mobile: user.mobile,
        }
      : order.userId,
    payoutSnapshot: stripPayout(order.payoutSnapshot as Record<string, unknown> | undefined, !!opts?.admin),
  };
}

export async function createP2pOrder(
  userId: string,
  input: {
    side: P2pSide;
    usdtAmount: number;
    paymentProof?: string;
    userNote?: string;
    bankAccountId?: string;
    upiAccountId?: string;
    idempotencyKey?: string;
  }
) {
  const config = await getP2pConfig();
  if (!config.enabled) throw ApiError.badRequest('P2P trading is currently closed');

  const usdtAmount = roundUsdt(input.usdtAmount);
  if (!(usdtAmount > 0)) throw ApiError.badRequest('Enter a valid USDT amount');
  if (usdtAmount < config.minUsdt || usdtAmount > config.maxUsdt) {
    throw ApiError.badRequest(`USDT amount must be between ${config.minUsdt} and ${config.maxUsdt}`);
  }

  if (input.idempotencyKey) {
    const existing = await P2pOrder.findOne({ idempotencyKey: input.idempotencyKey, userId });
    if (existing) return existing;
  }

  const pendingCount = await P2pOrder.countDocuments({ userId, status: 'pending' });
  if (pendingCount >= 3) throw ApiError.badRequest('You already have 3 pending P2P orders');

  const { price, feeInr, inrAmount } = quote(input.side, usdtAmount, config);
  if (!(inrAmount > 0)) throw ApiError.badRequest('INR amount is too small after fee');

  await ensureUserWallets(userId);

  let payoutType: 'bank' | 'upi' | undefined;
  let payoutSnapshot: Record<string, unknown> | undefined;

  if (input.side === 'buy') {
    if (!config.upiId && !config.accountNumber) {
      throw ApiError.badRequest('P2P merchant payment details are not set yet');
    }
    if (!input.paymentProof?.trim()) throw ApiError.badRequest('UTR / payment reference required');
  } else {
    if (input.upiAccountId) {
      const upi = await UserUpi.findOne({ _id: input.upiAccountId, userId });
      if (!upi) throw ApiError.badRequest('Saved UPI ID not found');
      payoutType = 'upi';
      payoutSnapshot = { upiId: upi.upiId, accountHolderName: upi.accountHolderName };
    } else if (input.bankAccountId) {
      const bank = await BankAccount.findOne({ _id: input.bankAccountId, userId });
      if (!bank) throw ApiError.badRequest('Bank account not found');
      payoutType = 'bank';
      payoutSnapshot = {
        bankName: bank.bankName,
        accountHolderName: bank.accountHolderName,
        accountNumberLast4: bank.accountNumberLast4,
        ifscCode: bank.ifscCode,
        accountNumberEncrypted: bank.accountNumberEncrypted,
      };
    } else {
      throw ApiError.badRequest('Select a bank account or UPI ID for INR payout');
    }
  }

  const session = await mongoose.startSession();
  try {
    let created: InstanceType<typeof P2pOrder> | undefined;
    await session.withTransaction(async () => {
      const [order] = await P2pOrder.create(
        [
          {
            orderId: generateP2pOrderId(),
            userId,
            side: input.side,
            usdtAmount,
            price,
            feePercent: config.feePercent,
            feeInr,
            inrAmount,
            status: 'pending',
            paymentProof: input.paymentProof?.trim(),
            userNote: input.userNote?.trim(),
            payoutType,
            payoutSnapshot,
            merchantSnapshot: input.side === 'buy' ? merchantSnapshot(config) : undefined,
            idempotencyKey: input.idempotencyKey,
          },
        ],
        { session }
      );
      created = order;

      if (input.side === 'sell') {
        await applyLedgerEntry({
          userId,
          walletType: 'usdt',
          type: 'debit',
          amount: usdtAmount,
          description: `P2P sell lock ${order!.orderId}`,
          referenceType: 'p2p',
          referenceId: order!._id.toString(),
          idempotencyKey: `p2p-sell-lock-${order!._id.toString()}`,
          session,
        });
      }
    });
    return created!;
  } finally {
    session.endSession();
  }
}

export async function listUserP2pOrders(userId: string, opts: { skip: number; limit: number }) {
  const [items, total] = await Promise.all([
    P2pOrder.find({ userId }).sort({ createdAt: -1 }).skip(opts.skip).limit(opts.limit).lean(),
    P2pOrder.countDocuments({ userId }),
  ]);
  return { items: items.map((item) => serializeOrder(item as unknown as Record<string, unknown>)), total };
}

export async function cancelP2pOrder(userId: string, orderId: string) {
  const session = await mongoose.startSession();
  try {
    let updated: InstanceType<typeof P2pOrder> | undefined;
    await session.withTransaction(async () => {
      const order = await P2pOrder.findOne({ _id: orderId, userId }).session(session);
      if (!order) throw ApiError.notFound('P2P order not found');
      if (order.status !== 'pending') throw ApiError.badRequest('Only pending orders can be cancelled');

      if (order.side === 'sell') {
        await applyLedgerEntry({
          userId,
          walletType: 'usdt',
          type: 'credit',
          amount: order.usdtAmount,
          description: `P2P sell cancelled ${order.orderId}`,
          referenceType: 'p2p',
          referenceId: order._id.toString(),
          idempotencyKey: `p2p-sell-refund-${order._id.toString()}`,
          session,
        });
      }

      order.status = 'cancelled';
      await order.save({ session });
      updated = order;
    });
    return updated!;
  } finally {
    session.endSession();
  }
}

export async function adminListP2pOrders(opts: { skip: number; limit: number; status?: string; side?: string }) {
  const filter: Record<string, unknown> = {};
  if (opts.status) filter.status = opts.status;
  if (opts.side) filter.side = opts.side;
  const [items, total] = await Promise.all([
    P2pOrder.find(filter).populate('userId', 'fullName email mobile').sort({ createdAt: -1 }).skip(opts.skip).limit(opts.limit).lean(),
    P2pOrder.countDocuments(filter),
  ]);
  return {
    items: items.map((item) => serializeOrder(item as unknown as Record<string, unknown>, { admin: true })),
    total,
  };
}

export async function adminApproveP2pOrder(orderId: string, adminId: string) {
  const session = await mongoose.startSession();
  try {
    let updated: InstanceType<typeof P2pOrder> | undefined;
    await session.withTransaction(async () => {
      const order = await P2pOrder.findById(orderId).session(session);
      if (!order) throw ApiError.notFound('P2P order not found');
      if (order.status !== 'pending') throw ApiError.badRequest('Order already processed');

      await ensureUserWallets(order.userId.toString(), session);

      if (order.side === 'buy') {
        await applyLedgerEntry({
          userId: order.userId.toString(),
          walletType: 'usdt',
          type: 'credit',
          amount: order.usdtAmount,
          description: `P2P buy ${order.orderId}`,
          referenceType: 'p2p',
          referenceId: order._id.toString(),
          idempotencyKey: `p2p-buy-credit-${order._id.toString()}`,
          session,
        });
      }

      order.status = 'completed';
      order.processedBy = new mongoose.Types.ObjectId(adminId);
      await order.save({ session });
      updated = order;

      await Notification.create(
        [
          {
            userId: order.userId,
            title: order.side === 'buy' ? 'P2P buy completed' : 'P2P sell completed',
            message:
              order.side === 'buy'
                ? `${order.usdtAmount} USDT credited to your USDT wallet.`
                : `INR payout of Rs. ${order.inrAmount} marked paid for ${order.usdtAmount} USDT.`,
            type: 'p2p',
            meta: { orderId: order.orderId },
          },
        ],
        { session }
      );
    });
    return updated!;
  } finally {
    session.endSession();
  }
}

export async function adminRejectP2pOrder(orderId: string, adminId: string, reason: string) {
  const session = await mongoose.startSession();
  try {
    let updated: InstanceType<typeof P2pOrder> | undefined;
    await session.withTransaction(async () => {
      const order = await P2pOrder.findById(orderId).session(session);
      if (!order) throw ApiError.notFound('P2P order not found');
      if (order.status !== 'pending') throw ApiError.badRequest('Order already processed');

      if (order.side === 'sell') {
        await applyLedgerEntry({
          userId: order.userId.toString(),
          walletType: 'usdt',
          type: 'credit',
          amount: order.usdtAmount,
          description: `P2P sell rejected ${order.orderId}`,
          referenceType: 'p2p',
          referenceId: order._id.toString(),
          idempotencyKey: `p2p-sell-refund-${order._id.toString()}`,
          session,
        });
      }

      order.status = 'rejected';
      order.processedBy = new mongoose.Types.ObjectId(adminId);
      order.rejectionReason = reason;
      await order.save({ session });
      updated = order;

      await Notification.create(
        [
          {
            userId: order.userId,
            title: 'P2P order rejected',
            message: reason,
            type: 'p2p',
            meta: { orderId: order.orderId },
          },
        ],
        { session }
      );
    });
    return updated!;
  } finally {
    session.endSession();
  }
}
