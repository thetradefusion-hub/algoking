import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Card } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { StatusBadge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import {
  approveAdminP2pOrder,
  fetchAdminP2pOrders,
  fetchAdminP2pSettings,
  rejectAdminP2pOrder,
  updateAdminP2pSettings,
  type P2pConfig,
} from '@/services/adminService'
import { formatAsINR, formatDate, formatUSDT } from '@/lib/format'
import { getErrorMessage } from '@/services/api'

const EMPTY: P2pConfig = {
  enabled: true,
  buyPrice: 91,
  sellPrice: 89,
  minUsdt: 10,
  maxUsdt: 5000,
  feePercent: 0,
  merchantName: 'AlgoKing P2P',
  upiId: '',
  bankName: '',
  accountHolder: '',
  accountNumber: '',
  ifsc: '',
  buyInstructions: '',
  sellInstructions: '',
}

export function AdminP2pPage() {
  const qc = useQueryClient()
  const settingsQuery = useQuery({ queryKey: ['admin-p2p-settings'], queryFn: fetchAdminP2pSettings })
  const ordersQuery = useQuery({ queryKey: ['admin-p2p-orders'], queryFn: () => fetchAdminP2pOrders() })
  const [form, setForm] = useState<P2pConfig>(EMPTY)

  useEffect(() => {
    if (settingsQuery.data) setForm({ ...EMPTY, ...settingsQuery.data })
  }, [settingsQuery.data])

  const saveMutation = useMutation({
    mutationFn: () =>
      updateAdminP2pSettings({
        ...form,
        buyPrice: Number(form.buyPrice),
        sellPrice: Number(form.sellPrice),
        minUsdt: Number(form.minUsdt),
        maxUsdt: Number(form.maxUsdt),
        feePercent: Number(form.feePercent),
      }),
    onSuccess: async () => {
      toast.success('P2P settings saved')
      await qc.invalidateQueries({ queryKey: ['admin-p2p-settings'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const set = (key: keyof P2pConfig, value: string | boolean) =>
    setForm((prev) => ({ ...prev, [key]: value }) as P2pConfig)

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">P2P Trading</h1>
        <p className="text-sm text-brand-muted">Set USDT buy/sell rates, merchant payout details, and approve orders</p>
      </div>

      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <p className="font-semibold">P2P settings</p>
          <Button
            size="sm"
            variant={form.enabled ? 'primary' : 'outline'}
            onClick={() => set('enabled', !form.enabled)}
          >
            Trading: {form.enabled ? 'ON' : 'OFF'}
          </Button>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <Input label="Buy price (INR / USDT)" type="number" value={form.buyPrice} onChange={(e) => set('buyPrice', e.target.value)} />
          <Input label="Sell price (INR / USDT)" type="number" value={form.sellPrice} onChange={(e) => set('sellPrice', e.target.value)} />
          <Input label="Fee %" type="number" value={form.feePercent} onChange={(e) => set('feePercent', e.target.value)} />
          <Input label="Min USDT" type="number" value={form.minUsdt} onChange={(e) => set('minUsdt', e.target.value)} />
          <Input label="Max USDT" type="number" value={form.maxUsdt} onChange={(e) => set('maxUsdt', e.target.value)} />
          <Input label="Merchant name" value={form.merchantName} onChange={(e) => set('merchantName', e.target.value)} />
          <Input label="Merchant UPI ID" value={form.upiId} onChange={(e) => set('upiId', e.target.value)} />
          <Input label="Bank name" value={form.bankName} onChange={(e) => set('bankName', e.target.value)} />
          <Input label="Account holder" value={form.accountHolder} onChange={(e) => set('accountHolder', e.target.value)} />
          <Input label="Account number" value={form.accountNumber} onChange={(e) => set('accountNumber', e.target.value)} />
          <Input label="IFSC" value={form.ifsc} onChange={(e) => set('ifsc', e.target.value)} />
        </div>
        <Input label="Buy instructions" value={form.buyInstructions} onChange={(e) => set('buyInstructions', e.target.value)} />
        <Input label="Sell instructions" value={form.sellInstructions} onChange={(e) => set('sellInstructions', e.target.value)} />
        <Button loading={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
          Save P2P settings
        </Button>
      </Card>

      <div className="space-y-3">
        <h2 className="text-lg font-bold">P2P orders</h2>
        {!ordersQuery.isLoading && !(ordersQuery.data?.data || []).length ? (
          <EmptyState title="No P2P orders" description="User buy and sell requests will appear here." />
        ) : null}
        {(ordersQuery.data?.data || []).map(
          (order: {
            _id: string
            orderId: string
            side: string
            status: string
            usdtAmount: number
            inrAmount: number
            price: number
            paymentProof?: string
            createdAt: string
            userId?: { fullName?: string; email?: string }
            payoutType?: string
            payoutSnapshot?: {
              upiId?: string
              bankName?: string
              accountHolderName?: string
              accountNumber?: string
              accountNumberLast4?: string
              ifscCode?: string
            }
          }) => (
            <Card key={order._id} className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{order.userId?.fullName || 'User'}</p>
                  <p className="text-xs text-brand-muted">{order.userId?.email}</p>
                  <p className="mt-1 text-sm font-bold capitalize">
                    {order.side} {formatUSDT(order.usdtAmount)} · {formatAsINR(order.inrAmount)}
                  </p>
                  <p className="text-xs text-brand-muted">
                    Rate {formatAsINR(order.price)} · {order.orderId} · {formatDate(order.createdAt)}
                  </p>
                  {order.paymentProof ? (
                    <p className="mt-1 text-xs">
                      UTR: <span className="font-medium">{order.paymentProof}</span>
                    </p>
                  ) : null}
                  {order.side === 'sell' && order.payoutSnapshot ? (
                    <p className="mt-1 text-xs text-brand-muted">
                      Payout {order.payoutType?.toUpperCase()}:{' '}
                      {order.payoutSnapshot.upiId ||
                        [
                          order.payoutSnapshot.bankName,
                          order.payoutSnapshot.accountHolderName,
                          order.payoutSnapshot.accountNumber ||
                            (order.payoutSnapshot.accountNumberLast4
                              ? `****${order.payoutSnapshot.accountNumberLast4}`
                              : ''),
                          order.payoutSnapshot.ifscCode,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                    </p>
                  ) : null}
                </div>
                <StatusBadge status={order.status} />
              </div>
              {order.status === 'pending' ? (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        await approveAdminP2pOrder(order._id)
                        toast.success(order.side === 'buy' ? 'USDT credited' : 'Sell marked paid')
                        await qc.invalidateQueries({ queryKey: ['admin-p2p-orders'] })
                      } catch (e) {
                        toast.error(getErrorMessage(e))
                      }
                    }}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      try {
                        await rejectAdminP2pOrder(order._id, 'Rejected by admin')
                        toast.success('P2P order rejected')
                        await qc.invalidateQueries({ queryKey: ['admin-p2p-orders'] })
                      } catch (e) {
                        toast.error(getErrorMessage(e))
                      }
                    }}
                  >
                    Reject
                  </Button>
                </div>
              ) : null}
            </Card>
          )
        )}
      </div>
    </div>
  )
}
