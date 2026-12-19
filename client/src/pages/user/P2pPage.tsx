import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeftRight, Copy } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { StatusBadge } from '@/components/ui/Badge'
import { Skeleton } from '@/components/ui/Skeleton'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  cancelP2pOrder,
  createP2pOrder,
  fetchBanks,
  fetchP2pConfig,
  fetchP2pOrders,
  fetchUpis,
} from '@/services/userService'
import { formatAsINR, formatDate, formatUSDT } from '@/lib/format'
import { getErrorMessage } from '@/services/api'
import { cn, idempotencyKey } from '@/lib/utils'

type Side = 'buy' | 'sell'
type PayoutKind = 'bank' | 'upi'

export function P2pPage() {
  const qc = useQueryClient()
  const [side, setSide] = useState<Side>('buy')
  const [amount, setAmount] = useState('10')
  const [proof, setProof] = useState('')
  const [payoutKind, setPayoutKind] = useState<PayoutKind>('upi')
  const [bankAccountId, setBankAccountId] = useState('')
  const [upiAccountId, setUpiAccountId] = useState('')

  const configQuery = useQuery({ queryKey: ['p2p-config'], queryFn: fetchP2pConfig })
  const ordersQuery = useQuery({ queryKey: ['p2p-orders'], queryFn: () => fetchP2pOrders() })
  const banks = useQuery({ queryKey: ['banks'], queryFn: fetchBanks })
  const upis = useQuery({ queryKey: ['upis'], queryFn: fetchUpis })

  const config = configQuery.data?.config
  const usdtBalance = Number(configQuery.data?.usdtBalance || 0)
  const usdtAmount = Number(amount || 0)

  const quote = useMemo(() => {
    if (!config || !(usdtAmount > 0)) return { price: 0, feeInr: 0, inrAmount: 0 }
    const price = side === 'buy' ? config.buyPrice : config.sellPrice
    const gross = Number((usdtAmount * price).toFixed(2))
    const feeInr = Number(((gross * config.feePercent) / 100).toFixed(2))
    const inrAmount = side === 'buy' ? Number((gross + feeInr).toFixed(2)) : Number((gross - feeInr).toFixed(2))
    return { price, feeInr, inrAmount }
  }, [config, side, usdtAmount])

  const mutation = useMutation({
    mutationFn: () =>
      createP2pOrder({
        side,
        usdtAmount,
        paymentProof: side === 'buy' ? proof.trim() : undefined,
        bankAccountId: side === 'sell' && payoutKind === 'bank' ? bankAccountId : undefined,
        upiAccountId: side === 'sell' && payoutKind === 'upi' ? upiAccountId : undefined,
        idempotencyKey: idempotencyKey('p2p'),
      }),
    onSuccess: async () => {
      toast.success(side === 'buy' ? 'Buy order submitted for admin approval' : 'Sell order submitted — USDT locked')
      setProof('')
      await qc.invalidateQueries({ queryKey: ['p2p-orders'] })
      await qc.invalidateQueries({ queryKey: ['p2p-config'] })
      await qc.invalidateQueries({ queryKey: ['wallets'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const cancelMutation = useMutation({
    mutationFn: cancelP2pOrder,
    onSuccess: async () => {
      toast.success('P2P order cancelled')
      await qc.invalidateQueries({ queryKey: ['p2p-orders'] })
      await qc.invalidateQueries({ queryKey: ['p2p-config'] })
      await qc.invalidateQueries({ queryKey: ['wallets'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const copyText = async (value?: string) => {
    if (!value) return
    await navigator.clipboard.writeText(value)
    toast.success('Copied')
  }

  const canSubmit = (() => {
    if (!config?.enabled || mutation.isPending) return false
    if (!(usdtAmount >= (config.minUsdt || 0) && usdtAmount <= (config.maxUsdt || 0))) return false
    if (side === 'buy') return proof.trim().length >= 4 && !!(config.upiId || config.accountNumber)
    if (usdtAmount > usdtBalance) return false
    if (payoutKind === 'upi') return !!upiAccountId
    return !!bankAccountId
  })()

  if (configQuery.isLoading) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-40 rounded-[18px]" />
        <Skeleton className="h-56 rounded-[18px]" />
      </div>
    )
  }

  return (
    <div className="pb-4">
      <div className="brand-gradient relative overflow-hidden px-4 pb-10 pt-5 text-white">
        <div className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full bg-brand-gold/20 blur-2xl" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/65">AlgoKing P2P</p>
        <div className="mt-2 flex items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">USDT Buy & Sell</h1>
            <p className="mt-1 text-xs text-white/75">Rates set by admin · settlement after approval</p>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/12 ring-1 ring-white/20">
            <ArrowLeftRight className="h-6 w-6 text-brand-gold" />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-white/12 p-3 ring-1 ring-white/15">
            <p className="text-[10px] text-white/70">Buy</p>
            <p className="mt-0.5 text-sm font-bold">{formatAsINR(config?.buyPrice)} </p>
          </div>
          <div className="rounded-2xl bg-white/12 p-3 ring-1 ring-white/15">
            <p className="text-[10px] text-white/70">Sell</p>
            <p className="mt-0.5 text-sm font-bold">{formatAsINR(config?.sellPrice)}</p>
          </div>
          <div className="rounded-2xl bg-white/12 p-3 ring-1 ring-white/15">
            <p className="text-[10px] text-white/70">USDT wallet</p>
            <p className="mt-0.5 truncate text-sm font-bold">{formatUSDT(usdtBalance)}</p>
          </div>
        </div>
      </div>

      <div className="relative z-10 -mt-4 space-y-4 px-4">
        {!config?.enabled ? (
          <EmptyState title="P2P closed" description="Admin has paused USDT buy and sell for now." />
        ) : (
          <div className="ak-card space-y-3 p-4">
            <div className="flex gap-1.5 rounded-2xl bg-brand-bg p-1.5">
              {(['buy', 'sell'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSide(key)}
                  className={cn(
                    'flex-1 rounded-2xl px-3 py-2 text-xs font-semibold capitalize',
                    side === key ? 'brand-gradient text-white' : 'text-brand-muted'
                  )}
                >
                  {key} USDT
                </button>
              ))}
            </div>

            <Input
              label="USDT amount"
              type="number"
              min={config.minUsdt}
              max={config.maxUsdt}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <p className="text-[11px] text-brand-muted">
              Min {config.minUsdt} · Max {config.maxUsdt} USDT
              {config.feePercent ? ` · Fee ${config.feePercent}%` : ''}
            </p>

            <div className="rounded-2xl bg-brand-bg px-3 py-3 text-sm">
              <div className="flex justify-between">
                <span className="text-brand-muted">Rate</span>
                <span className="font-semibold">{formatAsINR(quote.price)} / USDT</span>
              </div>
              <div className="mt-1 flex justify-between">
                <span className="text-brand-muted">Fee</span>
                <span className="font-semibold">{formatAsINR(quote.feeInr)}</span>
              </div>
              <div className="mt-1 flex justify-between">
                <span className="text-brand-muted">{side === 'buy' ? 'You pay' : 'You receive'}</span>
                <span className="font-bold text-brand-primary">{formatAsINR(quote.inrAmount)}</span>
              </div>
            </div>

            {side === 'buy' ? (
              <div className="space-y-2">
                <p className="text-sm font-semibold">Pay merchant</p>
                <p className="text-xs text-brand-muted">{config.buyInstructions}</p>
                <MerchantRow label="Merchant" value={config.merchantName} onCopy={copyText} />
                <MerchantRow label="UPI ID" value={config.upiId} onCopy={copyText} />
                <MerchantRow label="Bank" value={config.bankName} onCopy={copyText} />
                <MerchantRow label="Account holder" value={config.accountHolder} onCopy={copyText} />
                <MerchantRow label="Account number" value={config.accountNumber} onCopy={copyText} />
                <MerchantRow label="IFSC" value={config.ifsc} onCopy={copyText} />
                {!config.upiId && !config.accountNumber ? (
                  <p className="text-xs text-brand-danger">Merchant payment details are not set yet.</p>
                ) : null}
                <Input
                  label="UTR / payment reference"
                  placeholder="Enter UTR after payment"
                  value={proof}
                  onChange={(e) => setProof(e.target.value)}
                />
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-brand-muted">{config.sellInstructions}</p>
                <div className="flex gap-1.5 rounded-2xl bg-brand-bg p-1.5">
                  {(['upi', 'bank'] as const).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPayoutKind(key)}
                      className={cn(
                        'flex-1 rounded-2xl px-3 py-2 text-xs font-semibold uppercase',
                        payoutKind === key ? 'brand-gradient text-white' : 'text-brand-muted'
                      )}
                    >
                      {key}
                    </button>
                  ))}
                </div>
                {payoutKind === 'upi' ? (
                  <label className="block space-y-1.5 text-sm">
                    <span className="font-semibold">Receive INR on UPI</span>
                    <select
                      className="h-12 w-full rounded-2xl border border-brand-primary/10 bg-white px-3"
                      value={upiAccountId}
                      onChange={(e) => setUpiAccountId(e.target.value)}
                    >
                      <option value="">Select UPI ID</option>
                      {(upis.data || []).map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.upiId}
                        </option>
                      ))}
                    </select>
                    {!upis.data?.length ? (
                      <Link to="/profile/banks" className="text-sm font-medium text-brand-primary">
                        Add a UPI ID first →
                      </Link>
                    ) : null}
                  </label>
                ) : (
                  <label className="block space-y-1.5 text-sm">
                    <span className="font-semibold">Receive INR on bank</span>
                    <select
                      className="h-12 w-full rounded-2xl border border-brand-primary/10 bg-white px-3"
                      value={bankAccountId}
                      onChange={(e) => setBankAccountId(e.target.value)}
                    >
                      <option value="">Select account</option>
                      {(banks.data || []).map(
                        (b: { id: string; bankName: string; accountNumberMasked: string }) => (
                          <option key={b.id} value={b.id}>
                            {b.bankName} · {b.accountNumberMasked}
                          </option>
                        )
                      )}
                    </select>
                    {!banks.data?.length ? (
                      <Link to="/profile/banks" className="text-sm font-medium text-brand-primary">
                        Add a bank account first →
                      </Link>
                    ) : null}
                  </label>
                )}
                {usdtAmount > usdtBalance ? (
                  <p className="text-xs text-brand-danger">Insufficient USDT wallet balance. Buy USDT first.</p>
                ) : null}
              </div>
            )}

            <Button className="w-full" size="lg" disabled={!canSubmit} loading={mutation.isPending} onClick={() => mutation.mutate()}>
              {side === 'buy' ? 'Submit buy order' : 'Submit sell order'}
            </Button>
          </div>
        )}

        <div>
          <h2 className="mb-2 text-sm font-bold text-brand-text">P2P history</h2>
          {ordersQuery.isLoading ? <Skeleton className="h-24 rounded-[18px]" /> : null}
          {!ordersQuery.isLoading && !(ordersQuery.data?.data || []).length ? (
            <EmptyState title="No P2P orders" description="Your buy and sell orders will appear here." />
          ) : null}
          <div className="space-y-2">
            {(ordersQuery.data?.data || []).map(
              (order: {
                _id: string
                orderId: string
                side: string
                usdtAmount: number
                inrAmount: number
                status: string
                createdAt: string
              }) => (
                <div key={order._id} className="ak-card p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold capitalize text-brand-text">
                        {order.side} {formatUSDT(order.usdtAmount)}
                      </p>
                      <p className="text-xs text-brand-muted">
                        {formatAsINR(order.inrAmount)} · {formatDate(order.createdAt)}
                      </p>
                      <p className="mt-1 text-[10px] text-brand-muted">{order.orderId}</p>
                    </div>
                    <StatusBadge status={order.status} />
                  </div>
                  {order.status === 'pending' ? (
                    <Button
                      className="mt-3"
                      size="sm"
                      variant="outline"
                      loading={cancelMutation.isPending}
                      onClick={() => cancelMutation.mutate(order._id)}
                    >
                      Cancel
                    </Button>
                  ) : null}
                </div>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function MerchantRow({
  label,
  value,
  onCopy,
}: {
  label: string
  value?: string
  onCopy: (value?: string) => void
}) {
  if (!value) return null
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-brand-bg px-3 py-2">
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-brand-muted">{label}</p>
        <p className="break-all text-sm font-semibold text-brand-text">{value}</p>
      </div>
      <button type="button" onClick={() => onCopy(value)} className="rounded-lg p-1.5 text-brand-primary">
        <Copy className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
