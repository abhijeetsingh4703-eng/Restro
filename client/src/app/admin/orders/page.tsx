'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import {
  CheckCircle,
  XCircle,
  Clock,
  ChefHat,
  Eye,
  Filter,
  Search,
  AlertTriangle,
  RefreshCw,
  LayoutGrid,
  List,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import api from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import { connectSocket, joinRestaurant, getSocket } from '@/lib/socket';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface OrderItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  notes?: string;
}

interface Order {
  _id: string;
  orderNumber: string;
  tableNumber: number;
  items: OrderItem[];
  totalAmount: number;
  paymentMode: 'pay-now' | 'pay-later';
  paymentStatus: 'paid' | 'unpaid' | 'refunded' | 'partial';
  orderStatus: string;
  estimatedTime?: number;
  customerName?: string;
  customerPhone?: string;
  createdAt: string;
  approvedAt?: string;
  cookingStartedAt?: string;
  readyAt?: string;
  servedAt?: string;
}

const statusColor: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-600 border-amber-200',
  approved: 'bg-blue-50 text-blue-600 border-blue-200',
  rejected: 'bg-red-50 text-red-600 border-red-200',
  cooking: 'bg-orange-50 text-orange-600 border-orange-200',
  preparation: 'bg-purple-50 text-purple-600 border-purple-200',
  plating: 'bg-cyan-50 text-cyan-600 border-cyan-200',
  ready: 'bg-emerald-50 text-emerald-600 border-emerald-200',
  served: 'bg-green-50 text-green-600 border-green-200',
  completed: 'bg-green-50 text-green-600 border-green-200',
  cancelled: 'bg-zinc-100 text-zinc-600 border-zinc-200',
};

export default function AdminOrdersPage() {
  const { restaurant } = useAuthStore();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectDialog, setShowRejectDialog] = useState(false);
  const [rejectingOrderId, setRejectingOrderId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');

  // Live clock for overdue timers
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const audioContextRef = useRef<AudioContext | null>(null);

  // Pre-initialize and resume AudioContext on first user interaction to bypass browser autoplay blocks
  useEffect(() => {
    const initCtx = () => {
      if (audioContextRef.current) return;
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioContextRef.current = ctx;
          console.log('[Audio] AudioContext initialized and unlocked on user gesture');
        }
      } catch (err) {
        console.warn('[Audio] Failed to initialize AudioContext:', err);
      }
    };
    
    window.addEventListener('click', initCtx, { once: true });
    window.addEventListener('keydown', initCtx, { once: true });
    window.addEventListener('touchstart', initCtx, { once: true });
    
    return () => {
      window.removeEventListener('click', initCtx);
      window.removeEventListener('keydown', initCtx);
      window.removeEventListener('touchstart', initCtx);
    };
  }, []);

  // D: play a soft ding when a new order arrives
  const playAlert = useCallback(() => {
    try {
      let ctx = audioContextRef.current;
      if (!ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          ctx = new AudioCtx();
        }
      }
      
      if (!ctx) return;
      
      if (ctx.state === 'suspended') {
        ctx.resume();
      }
      
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.4, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      osc.start(); osc.stop(ctx.currentTime + 0.6);
      console.log('[Audio] Ding played successfully!');
    } catch (err) {
      console.warn('[Audio] Failed to play order alert:', err);
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const { data } = await api.get('/orders');
      setOrders(data.orders || data || []);
    } catch {
      toast.error('Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  useEffect(() => {
    if (!restaurant?._id) return;
    const socket = connectSocket();
    joinRestaurant(restaurant._id);

    socket.on('order:new', () => { fetchOrders(); playAlert(); });
    socket.on('order:status-update', () => fetchOrders());

    return () => {
      socket.off('order:new');
      socket.off('order:status-update');
    };
  }, [restaurant, fetchOrders]);

  const handleApprove = async (orderId: string) => {
    try {
      await api.post(`/orders/${orderId}/approve`);
      toast.success('Order approved and sent to kitchen');
      fetchOrders();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Failed to approve';
      toast.error(msg);
    }
  };

  const handleStatusUpdate = async (orderId: string, status: string) => {
    try {
      await api.patch(`/orders/${orderId}/status`, { status });
      const labels: Record<string, string> = { cooking: 'Cooking started', ready: 'Order marked as ready!', served: 'Order marked as served' };
      toast.success(labels[status] || `Status updated to ${status}`);
      fetchOrders();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Failed to update status';
      toast.error(msg);
    }
  };

  const handlePrintKOT = async (orderId: string) => {
    try {
      const resp = await api.get(`/kot/order/${orderId}`);
      const text: string = resp.data?.text || resp.data || '';
      const w = window.open('', '_blank')!;
      w.document.write(`<!DOCTYPE html><html><head><title>KOT</title>
        <style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:monospace;font-size:13px;padding:16px;white-space:pre-wrap;max-width:320px}</style>
      </head><body>${text.replace(/\n/g, '<br/>')}</body></html>`);
      w.document.close();
      w.onload = () => { w.focus(); w.print(); };
    } catch {
      toast.error('Failed to generate KOT');
    }
  };

  const handleReject = async () => {
    if (!rejectingOrderId) return;
    try {
      await api.post(`/orders/${rejectingOrderId}/reject`, { reason: rejectReason || 'Order rejected by admin' });
      toast.success('Order rejected');
      setShowRejectDialog(false);
      setRejectReason('');
      setRejectingOrderId(null);
      fetchOrders();
    } catch {
      toast.error('Failed to reject order');
    }
  };

  const filteredOrders = orders.filter((o) => {
    const matchesTab =
      tab === 'all' ||
      (tab === 'pending' && o.orderStatus === 'pending') ||
      (tab === 'active' && ['approved', 'cooking', 'preparation', 'plating'].includes(o.orderStatus)) ||
      (tab === 'ready' && ['ready', 'served'].includes(o.orderStatus)) ||
      (tab === 'completed' && ['completed', 'cancelled', 'rejected'].includes(o.orderStatus));

    const matchesSearch =
      !searchQuery ||
      o.orderNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
      o.tableNumber.toString().includes(searchQuery);

    return matchesTab && matchesSearch;
  });

  const pendingCount = orders.filter((o) => o.orderStatus === 'pending').length;
  const activeCount = orders.filter((o) => ['approved', 'cooking', 'preparation', 'plating'].includes(o.orderStatus)).length;

  const timeSince = (date: string) => {
    const mins = Math.floor((now - new Date(date).getTime()) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
  };

  // A: cooking minutes elapsed (from cookingStartedAt or approvedAt)
  const cookingMins = (order: Order) => {
    const ref = order.cookingStartedAt || order.approvedAt;
    if (!ref) return null;
    return Math.floor((now - new Date(ref).getTime()) / 60000);
  };

  // C: bulk approve all pending
  const handleApproveAll = async () => {
    const pending = orders.filter(o => o.orderStatus === 'pending');
    if (pending.length === 0) return;
    await Promise.allSettled(pending.map(o => api.post(`/orders/${o._id}/approve`)));
    toast.success(`Approved ${pending.length} order${pending.length > 1 ? 's' : ''}`);
    fetchOrders();
  };

  // --- Kanban Drag & Drop Handlers ---
  const handleDragStart = (e: React.DragEvent, orderId: string) => {
    e.dataTransfer.setData('orderId', orderId);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault(); // necessary to allow dropping
  };

  const handleDrop = async (e: React.DragEvent, targetColumn: string) => {
    e.preventDefault();
    const orderId = e.dataTransfer.getData('orderId');
    if (!orderId) return;

    const order = orders.find(o => o._id === orderId);
    if (!order) return;

    let newStatus = '';
    if (targetColumn === 'cooking' && ['pending', 'approved'].includes(order.orderStatus)) {
      // If it's pending, we need to approve it first, but for simplicity let's just approve it
      if (order.orderStatus === 'pending') await api.post(`/orders/${orderId}/approve`);
      newStatus = 'cooking';
    } else if (targetColumn === 'ready' && ['approved', 'cooking', 'preparation', 'plating'].includes(order.orderStatus)) {
      newStatus = 'ready';
    } else if (targetColumn === 'served' && order.orderStatus === 'ready') {
      newStatus = 'served';
    } else {
      toast.error('Invalid move. Check order status sequence.');
      return;
    }

    if (newStatus) {
      handleStatusUpdate(orderId, newStatus);
    }
  };

  const KANBAN_COLUMNS = [
    { id: 'pending', title: 'New Orders', emoji: '🛎️', statuses: ['pending'], bg: 'bg-amber-50/50', border: 'border-amber-200', text: 'text-amber-800' },
    { id: 'cooking', title: 'In Kitchen', emoji: '👨‍🍳', statuses: ['approved', 'cooking', 'preparation', 'plating'], bg: 'bg-orange-50/50', border: 'border-orange-200', text: 'text-orange-800' },
    { id: 'ready', title: 'Ready', emoji: '🔔', statuses: ['ready'], bg: 'bg-emerald-50/50', border: 'border-emerald-200', text: 'text-emerald-800' },
    { id: 'served', title: 'Completed', emoji: '✅', statuses: ['served', 'completed'], bg: 'bg-slate-50', border: 'border-slate-200', text: 'text-slate-600' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">Orders</h1>
          <p className="text-sm text-slate-500 mt-1">Manage and approve incoming orders</p>
        </div>
        <div className="flex items-center gap-2">
          {pendingCount > 1 && (
            <Button onClick={handleApproveAll} size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white h-9 gap-1.5 hidden sm:flex">
              <CheckCircle className="w-3.5 h-3.5" /> Approve All ({pendingCount})
            </Button>
          )}
          
          <div className="bg-slate-100 p-1 rounded-lg flex items-center border border-slate-200">
            <button 
              onClick={() => setViewMode('board')} 
              className={cn("px-2.5 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all", viewMode === 'board' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-700')}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Board
            </button>
            <button 
              onClick={() => setViewMode('list')} 
              className={cn("px-2.5 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-all", viewMode === 'list' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-700')}
            >
              <List className="w-3.5 h-3.5" /> List
            </button>
          </div>

          <Button onClick={fetchOrders} variant="outline" size="sm" className="border-slate-200 text-slate-600 hover:bg-slate-50 h-9 gap-1.5">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </Button>
        </div>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <Tabs value={tab} onValueChange={setTab} className="w-full sm:w-auto">
          <TabsList className="bg-slate-50 border border-slate-200">
            <TabsTrigger value="pending" className="data-[state=active]:bg-amber-50 data-[state=active]:text-amber-600">
              Pending {pendingCount > 0 && <Badge className="ml-1.5 bg-amber-100 text-amber-500 text-[10px] px-1">{pendingCount}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="active" className="data-[state=active]:bg-orange-50 data-[state=active]:text-orange-600">
              Active {activeCount > 0 && <Badge className="ml-1.5 bg-orange-50 text-slate-500 text-[10px] px-1">{activeCount}</Badge>}
            </TabsTrigger>
            <TabsTrigger value="ready" className="data-[state=active]:bg-emerald-50 data-[state=active]:text-emerald-600">Ready</TabsTrigger>
            <TabsTrigger value="completed" className="data-[state=active]:bg-white/10 data-[state=active]:text-slate-700">Done</TabsTrigger>
            <TabsTrigger value="all" className="data-[state=active]:bg-white/10 data-[state=active]:text-slate-700">All</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input
            placeholder="Search by order # or table..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 h-9"
          />
        </div>
      </div>

      {viewMode === 'board' ? (
        <div className="flex gap-4 overflow-x-auto pb-4 snap-x">
          {KANBAN_COLUMNS.map(col => {
            const colOrders = orders.filter(o => col.statuses.includes(o.orderStatus));
            return (
              <div 
                key={col.id} 
                className={cn("flex-shrink-0 w-80 flex flex-col gap-3 snap-center rounded-xl border p-3", col.bg, col.border)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, col.id)}
              >
                <div className="flex items-center justify-between mb-1 px-1">
                  <h3 className={cn("font-bold text-sm flex items-center gap-1.5", col.text)}>
                    <span>{col.emoji}</span> {col.title}
                  </h3>
                  <Badge className="bg-white/50 text-slate-700 border-slate-200">{colOrders.length}</Badge>
                </div>
                
                <div className="flex flex-col gap-3 min-h-[150px]">
                  {colOrders.length === 0 ? (
                    <div className="h-full flex items-center justify-center border-2 border-dashed border-slate-200/50 rounded-lg p-6">
                      <p className="text-xs font-medium text-slate-400 text-center">Drag orders here</p>
                    </div>
                  ) : (
                    colOrders.map(order => (
                      <Card 
                        key={order._id}
                        draggable
                        onDragStart={(e) => handleDragStart(e as unknown as React.DragEvent, order._id)}
                        onClick={() => setSelectedOrder(order)}
                        className={cn(
                          "cursor-grab active:cursor-grabbing border-slate-200 shadow-sm hover:shadow-md transition-all hover:-translate-y-0.5",
                          order.orderStatus === 'pending' && "border-l-[4px] border-l-amber-500"
                        )}
                      >
                        <CardContent className="p-3">
                          <div className="flex items-start justify-between mb-2">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                                T{order.tableNumber}
                              </span>
                              <span className="text-xs font-bold text-slate-400">
                                #{order.orderNumber}
                              </span>
                            </div>
                            <span className="text-[10px] text-slate-400 font-medium">
                              {timeSince(order.createdAt)}
                            </span>
                          </div>
                          
                          <p className="text-xs text-slate-600 line-clamp-2 mb-2 min-h-[32px]">
                            {order.items.map(i => `${i.quantity}× ${i.name}`).join(', ')}
                          </p>

                          <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100">
                            <span className="text-sm font-black text-slate-900">₹{order.totalAmount}</span>
                            
                            {['cooking','preparation','plating'].includes(order.orderStatus) && (() => {
                              const mins = cookingMins(order);
                              if (mins === null) return null;
                              const overdue = mins >= 20;
                              return (
                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${
                                  overdue ? 'bg-red-50 text-red-600 border-red-200 animate-pulse' : 'bg-orange-50 text-orange-500 border-orange-200'
                                }`}>⏱ {mins}m</span>
                              );
                            })()}

                            {order.orderStatus === 'pending' && (
                              <Button 
                                size="sm" 
                                className="h-6 text-[10px] px-2 bg-emerald-600 hover:bg-emerald-700"
                                onClick={(e) => { e.stopPropagation(); handleApprove(order._id); }}
                              >
                                Approve
                              </Button>
                            )}
                            {order.orderStatus === 'approved' && (
                              <Button 
                                size="sm" 
                                className="h-6 text-[10px] px-2 bg-orange-500 hover:bg-orange-600"
                                onClick={(e) => { e.stopPropagation(); handleStatusUpdate(order._id, 'cooking'); }}
                              >
                                Start
                              </Button>
                            )}
                            {['cooking', 'preparation', 'plating'].includes(order.orderStatus) && (
                              <Button 
                                size="sm" 
                                className="h-6 text-[10px] px-2 bg-emerald-600 hover:bg-emerald-700"
                                onClick={(e) => { e.stopPropagation(); handleStatusUpdate(order._id, 'ready'); }}
                              >
                                Ready
                              </Button>
                            )}
                            {order.orderStatus === 'ready' && (
                              <Button 
                                size="sm" 
                                className="h-6 text-[10px] px-2 bg-blue-600 hover:bg-blue-700"
                                onClick={(e) => { e.stopPropagation(); handleStatusUpdate(order._id, 'served'); }}
                              >
                                Served
                              </Button>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          {/* Orders list */}
          {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-white rounded-xl animate-pulse" />
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <Card className="bg-white border-slate-200">
          <CardContent className="py-16 text-center">
            <Clock className="w-12 h-12 text-slate-200 mx-auto mb-3" />
            <p className="text-slate-400">No orders in this category</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => (
            <Card
              key={order._id}
              className={cn(
                'bg-white border-slate-200 transition-all table-row-hover',
                order.orderStatus === 'pending' && 'border-l-[3px] border-l-amber-500 shadow-sm shadow-amber-50'
              )}
            >
              <CardContent className="p-4">
                <div className="flex flex-col md:flex-row md:items-center gap-4">
                  {/* Table badge */}
                  <div className="w-14 h-14 rounded-xl bg-slate-100 flex flex-col items-center justify-center shrink-0">
                    <span className="text-lg font-bold text-slate-700">T{order.tableNumber}</span>
                    <span className="text-[9px] text-slate-400 uppercase">Table</span>
                  </div>

                  {/* Order info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold">#{order.orderNumber}</span>
                      <Badge className={cn('text-[10px] px-1.5 border', statusColor[order.orderStatus])}>
                        {order.orderStatus.toUpperCase()}
                      </Badge>
                      <Badge
                        className={cn(
                          'text-[10px] px-1.5 border',
                          order.paymentStatus === 'paid'
                            ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                            : order.paymentStatus === 'refunded'
                              ? 'bg-purple-50 text-purple-600 border-purple-200'
                              : 'bg-red-50 text-red-600 border-red-200'
                        )}
                      >
                        {order.paymentStatus === 'paid' ? '💰 PAID' : order.paymentStatus === 'refunded' ? '↩ REFUNDED' : '⏳ NOT PAID'}
                      </Badge>
                      <span className="text-[11px] text-slate-400">{timeSince(order.createdAt)}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 truncate">
                      {order.items.map((i) => `${i.quantity}× ${i.name}`).join(' • ')}
                    </p>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      {order.customerName && (
                        <span className="text-[11px] text-slate-500">👤 {order.customerName}{order.customerPhone ? ` · ${order.customerPhone}` : ''}</span>
                      )}
                      {order.estimatedTime && (
                        <span className="text-[11px] text-blue-400/70">⏱ ETA: {order.estimatedTime} min</span>
                      )}
                      {order.paymentMode === 'pay-now' && order.paymentStatus !== 'paid' && (
                        <span className="text-[10px] font-bold text-amber-600 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full">⚠ Verify UPI payment</span>
                      )}
                    </div>
                  </div>

                  {/* Amount + overdue timer */}
                  <div className="text-right shrink-0">
                    <p className="text-xl font-black text-slate-900 stat-number">₹{order.totalAmount.toLocaleString()}</p>
                    <p className="text-[11px] text-slate-400">{order.items.length} item{order.items.length !== 1 ? 's' : ''}</p>
                    {['cooking','preparation','plating'].includes(order.orderStatus) && (() => {
                      const mins = cookingMins(order);
                      if (mins === null) return null;
                      const overdue = mins >= 20;
                      return (
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${
                          overdue ? 'bg-red-50 text-red-600 border-red-200 animate-pulse' : 'bg-orange-50 text-orange-500 border-orange-200'
                        }`}>🍳 {mins}m{overdue ? ' ⚠' : ''}</span>
                      );
                    })()}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    {order.orderStatus === 'pending' && (
                      <>
                        <Button
                          size="sm"
                          onClick={() => handleApprove(order._id)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white h-9 px-4"
                        >
                          <CheckCircle className="w-4 h-4 mr-1" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRejectingOrderId(order._id);
                            setShowRejectDialog(true);
                          }}
                          className="border-red-200 text-red-400 hover:bg-red-50 h-9 px-4"
                        >
                          <XCircle className="w-4 h-4 mr-1" /> Reject
                        </Button>
                      </>
                    )}
                    {order.orderStatus === 'approved' && (
                      <Button
                        size="sm"
                        onClick={() => handleStatusUpdate(order._id, 'cooking')}
                        className="bg-orange-500 hover:bg-orange-600 text-white h-9 px-4"
                      >
                        <ChefHat className="w-4 h-4 mr-1" /> Start Cooking
                      </Button>
                    )}
                    {['cooking', 'preparation', 'plating'].includes(order.orderStatus) && (
                      <Button
                        size="sm"
                        onClick={() => handleStatusUpdate(order._id, 'ready')}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white h-9 px-4"
                      >
                        <CheckCircle className="w-4 h-4 mr-1" /> Mark Ready
                      </Button>
                    )}
                    {order.orderStatus === 'ready' && (
                      <Button
                        size="sm"
                        onClick={() => handleStatusUpdate(order._id, 'served')}
                        className="bg-blue-600 hover:bg-blue-700 text-white h-9 px-4"
                      >
                        <CheckCircle className="w-4 h-4 mr-1" /> Mark Served
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelectedOrder(order)}
                      className="text-slate-500 hover:text-slate-900 hover:bg-slate-100 h-9"
                    >
                      <Eye className="w-4 h-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handlePrintKOT(order._id)}
                      title="Print KOT"
                      className="border-orange-200 text-orange-500 hover:bg-orange-50 h-9 px-2.5 text-xs font-semibold"
                    >
                      🖨 KOT
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      </>
      )}

      {/* Reject Dialog */}
      <Dialog open={showRejectDialog} onOpenChange={setShowRejectDialog}>
        <DialogContent className="bg-white border-slate-200 text-slate-900">
          <DialogHeader>
            <DialogTitle>Reject Order</DialogTitle>
            <DialogDescription className="text-slate-500">
              Provide a reason for rejection. The customer will be notified.
            </DialogDescription>
          </DialogHeader>
          {/* B: quick reason presets */}
          <div className="flex flex-wrap gap-2 mt-2">
            {['Item unavailable', 'Kitchen closed', 'Duplicate order', 'Customer request', 'Please pay first'].map(preset => (
              <button key={preset} onClick={() => setRejectReason(preset)}
                className={`text-xs px-2.5 py-1 rounded-full border cursor-pointer transition-colors ${
                  rejectReason === preset
                    ? 'bg-red-50 border-red-300 text-red-700 font-semibold'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-slate-300'
                }`}>
                {preset}
              </button>
            ))}
          </div>
          <Textarea
            placeholder="Or type a custom reason..."
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            className="bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400 mt-2"
            rows={2}
          />
          <div className="flex gap-3 mt-4 justify-end">
            <Button variant="ghost" onClick={() => setShowRejectDialog(false)} className="text-slate-500">
              Cancel
            </Button>
            <Button onClick={handleReject} className="bg-red-600 hover:bg-red-700 text-white">
              <XCircle className="w-4 h-4 mr-1" /> Reject Order
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Order Detail Dialog */}
      <Dialog open={!!selectedOrder} onOpenChange={() => setSelectedOrder(null)}>
        <DialogContent className="bg-white border-slate-200 text-slate-900 max-w-lg">
          <DialogHeader>
            <DialogTitle>Order #{selectedOrder?.orderNumber}</DialogTitle>
            <DialogDescription className="text-slate-500">
              Table {selectedOrder?.tableNumber} • {selectedOrder && timeSince(selectedOrder.createdAt)}
            </DialogDescription>
          </DialogHeader>
          {selectedOrder && (
            <div className="space-y-4 mt-2">
              <div className="flex gap-2 flex-wrap">
                <Badge className={cn('border', statusColor[selectedOrder.orderStatus])}>
                  {selectedOrder.orderStatus.toUpperCase()}
                </Badge>
                <Badge
                  className={cn(
                    'border',
                    selectedOrder.paymentStatus === 'paid'
                      ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
                      : 'bg-red-50 text-red-600 border-red-200'
                  )}
                >
                  {selectedOrder.paymentStatus.toUpperCase()}
                </Badge>
                <Badge variant="outline" className="border-slate-200 text-slate-500">
                  {selectedOrder.paymentMode === 'pay-now' ? '📱 Pay Online' : '🧾 Pay at Table'}
                </Badge>
                {selectedOrder.paymentMode === 'pay-now' && selectedOrder.paymentStatus !== 'paid' && (
                  <Badge className="bg-amber-50 text-amber-700 border-amber-200 border">⚠ Verify UPI payment before approving</Badge>
                )}
              </div>
              {(selectedOrder.customerName || selectedOrder.customerPhone) && (
                <div className="text-sm text-slate-600 bg-slate-50 rounded-lg px-3 py-2">
                  {selectedOrder.customerName && <span className="font-medium">👤 {selectedOrder.customerName}</span>}
                  {selectedOrder.customerPhone && <span className="text-slate-400 ml-2">· {selectedOrder.customerPhone}</span>}
                </div>
              )}

              <div className="space-y-2">
                {selectedOrder.items.map((item, i) => (
                  <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-white">
                    <div>
                      <span className="text-sm font-medium">{item.quantity}× {item.name}</span>
                      {item.notes && <p className="text-xs text-slate-400 mt-0.5">Note: {item.notes}</p>}
                    </div>
                    <span className="text-sm font-semibold">₹{(item.price * item.quantity).toLocaleString()}</span>
                  </div>
                ))}
              </div>

              <div className="flex justify-between pt-2 border-t border-slate-200">
                <span className="text-sm text-slate-500">Total</span>
                <span className="text-lg font-bold">₹{selectedOrder.totalAmount.toLocaleString()}</span>
              </div>

              {selectedOrder.orderStatus === 'pending' && (
                <div className="flex gap-3 pt-2">
                  <Button
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={() => {
                      handleApprove(selectedOrder._id);
                      setSelectedOrder(null);
                    }}
                  >
                    <CheckCircle className="w-4 h-4 mr-1" /> Approve
                  </Button>
                  <Button
                    variant="outline"
                    className="flex-1 border-red-200 text-red-400 hover:bg-red-50"
                    onClick={() => {
                      setRejectingOrderId(selectedOrder._id);
                      setShowRejectDialog(true);
                      setSelectedOrder(null);
                    }}
                  >
                    <XCircle className="w-4 h-4 mr-1" /> Reject
                  </Button>
                </div>
              )}
              {selectedOrder.orderStatus === 'approved' && (
                <div className="flex gap-3 pt-2">
                  <Button
                    className="w-full bg-orange-500 hover:bg-orange-600 text-white"
                    onClick={() => { handleStatusUpdate(selectedOrder._id, 'cooking'); setSelectedOrder(null); }}
                  >
                    <ChefHat className="w-4 h-4 mr-1" /> Start Cooking
                  </Button>
                </div>
              )}
              {['cooking', 'preparation', 'plating'].includes(selectedOrder.orderStatus) && (
                <div className="flex gap-3 pt-2">
                  <Button
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={() => { handleStatusUpdate(selectedOrder._id, 'ready'); setSelectedOrder(null); }}
                  >
                    <CheckCircle className="w-4 h-4 mr-1" /> Mark Ready
                  </Button>
                </div>
              )}
              {selectedOrder.orderStatus === 'ready' && (
                <div className="flex gap-3 pt-2">
                  <Button
                    className="w-full bg-blue-600 hover:bg-blue-700 text-white"
                    onClick={() => { handleStatusUpdate(selectedOrder._id, 'served'); setSelectedOrder(null); }}
                  >
                    <CheckCircle className="w-4 h-4 mr-1" /> Mark Served
                  </Button>
                </div>
              )}
              {/* KOT Print — available on any active/approved/cooking order */}
              {['pending','approved','cooking','preparation','plating','ready'].includes(selectedOrder.orderStatus) && (
                <Button
                  variant="outline"
                  className="w-full border-orange-200 text-orange-600 hover:bg-orange-50 mt-1"
                  onClick={() => { handlePrintKOT(selectedOrder._id); }}
                >
                  🖨 Print KOT (Kitchen Ticket)
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
