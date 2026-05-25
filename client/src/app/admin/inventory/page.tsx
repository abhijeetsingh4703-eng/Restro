'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Package, Search, Plus, AlertTriangle, Edit2, Trash2,
  ArrowUpDown, Link2, RefreshCw, CheckCircle,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import api from '@/lib/api';
import { cn } from '@/lib/utils';

interface InventoryItem {
  _id: string;
  name: string;
  category: string;
  quantity: number;
  committedQuantity: number;
  availableQuantity: number;
  unit: string;
  lowStockThreshold: number;
  isLowStock: boolean;
  updatedAt: string;
}

const emptyForm = {
  name: '', category: '', quantity: 0, unit: 'kg', lowStockThreshold: 5,
};

export default function InventoryPage() {
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [sortBy, setSortBy] = useState<'name' | 'quantity' | 'available'>('name');
  const [linking, setLinking] = useState(false);
  const [linkResult, setLinkResult] = useState<string | null>(null);

  const fetchInventory = useCallback(async () => {
    try {
      const { data } = await api.get('/inventory');
      // Server returns { items: [...] }
      setInventory(data?.items || []);
    } catch {
      // keep existing
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInventory();
    // Auto-refresh every 30s to show real-time stock changes from n8n
    const interval = setInterval(fetchInventory, 30000);
    return () => clearInterval(interval);
  }, [fetchInventory]);

  const openCreate = () => { setEditing(null); setForm(emptyForm); setDialogOpen(true); };
  const openEdit = (item: InventoryItem) => {
    setEditing(item);
    setForm({ name: item.name, category: item.category, quantity: item.quantity, unit: item.unit, lowStockThreshold: item.lowStockThreshold });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (editing) {
      await api.put(`/inventory/${editing._id}`, form).catch(() => {});
    } else {
      await api.post('/inventory', form).catch(() => {});
    }
    setDialogOpen(false);
    fetchInventory();
  };

  const handleDelete = async (id: string) => {
    await api.delete(`/inventory/${id}`).catch(() => {});
    setInventory(prev => prev.filter(i => i._id !== id));
  };

  const handleAutoLink = async () => {
    setLinking(true);
    setLinkResult(null);
    try {
      const { data } = await api.post('/inventory/auto-link', { overwrite: true });
      setLinkResult(`✅ ${data.message}`);
      fetchInventory();
    } catch {
      setLinkResult('❌ Auto-link failed. Try again.');
    } finally {
      setLinking(false);
    }
  };

  const handleClearAll = async () => {
    if (!window.confirm('Are you sure you want to delete ALL inventory items? This cannot be undone.')) return;
    try {
      await api.delete('/inventory/clear-all');
      setInventory([]);
    } catch {
      console.error('Failed to clear inventory');
    }
  };

  const lowStockItems = inventory.filter(i => i.isLowStock);

  const filtered = [...inventory]
    .filter(i =>
      i.name.toLowerCase().includes(search.toLowerCase()) ||
      i.category.toLowerCase().includes(search.toLowerCase())
    )
    .sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'quantity') return a.quantity - b.quantity;
      return (a.availableQuantity ?? a.quantity) - (b.availableQuantity ?? b.quantity);
    });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold bg-gradient-to-r from-emerald-500 to-teal-400 bg-clip-text text-transparent">
            Inventory
          </h1>
          <p className="text-sm text-slate-500 mt-1">Track stock levels — total, committed &amp; available</p>
        </div>
        <div className="flex items-center gap-2">
          {inventory.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleClearAll}
              className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 text-xs gap-1.5 transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              Clear All
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="border-slate-200 text-xs gap-1.5"
            onClick={handleAutoLink}
            disabled={linking}
          >
            {linking ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Link2 className="w-3 h-3" />}
            Auto-Link Menu
          </Button>
          <Button
            onClick={openCreate}
            className="bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-700 hover:to-teal-600"
          >
            <Plus className="w-4 h-4 mr-1" /> Add Item
          </Button>
        </div>
      </div>

      {/* Auto-link result */}
      {linkResult && (
        <div className={cn(
          'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm',
          linkResult.startsWith('✅') ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-600 border border-red-200'
        )}>
          <CheckCircle className="w-4 h-4 shrink-0" />
          {linkResult}
        </div>
      )}

      {/* Low Stock Alert */}
      {lowStockItems.length > 0 && (
        <Card className="bg-red-50 border-red-200">
          <CardContent className="p-4 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            <div>
              <p className="text-sm font-medium text-red-600">Low Stock Alert</p>
              <p className="text-xs text-red-600/60 mt-0.5">
                {lowStockItems.map(i => i.name).join(', ')} — below minimum threshold
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stock Legend */}
      <div className="flex items-center gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-slate-400 inline-block" />Total Stock</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />Committed (orders placed)</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />Available (free to use)</span>
      </div>

      {/* Search + Sort */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input
            placeholder="Search inventory..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="pl-9 bg-slate-50 border-slate-200 text-sm"
          />
        </div>
        <Button
          variant="outline" size="sm" className="border-slate-200 text-xs"
          onClick={() => setSortBy(sortBy === 'name' ? 'available' : sortBy === 'available' ? 'quantity' : 'name')}
        >
          <ArrowUpDown className="w-3 h-3 mr-1" />
          Sort: {sortBy === 'name' ? 'Name' : sortBy === 'available' ? 'Available' : 'Total'}
        </Button>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-400 hover:text-slate-700" onClick={fetchInventory} title="Refresh">
          <RefreshCw className="w-3.5 h-3.5" />
        </Button>
      </div>

      {/* Inventory Table */}
      <Card className="bg-white border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] text-slate-500 uppercase tracking-wider">
                <th className="text-left p-3 pl-5">Item</th>
                <th className="text-left p-3">Category</th>
                <th className="text-center p-3">Total Stock</th>
                <th className="text-center p-3">Committed</th>
                <th className="text-center p-3">Available</th>
                <th className="text-center p-3">Min Stock</th>
                <th className="text-right p-3 pr-5">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="text-center py-10 text-slate-400 text-sm">Loading...</td></tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-0">
                    <div className="flex flex-col items-center justify-center py-20 px-4 text-center animate-fade-in bg-slate-50/30">
                      <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mb-4 animate-float-slow shadow-sm">
                        <Package className="w-8 h-8 text-slate-400" />
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 mb-1">Pantry is Empty</h3>
                      <p className="text-sm text-slate-500 max-w-sm mb-6 leading-relaxed">
                        Track your physical ingredients here. Add items manually or use Auto-Link to generate inventory from your menu recipes.
                      </p>
                      <Button onClick={openCreate} className="bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm hover:shadow-md transition-all hover:-translate-y-0.5">
                        <Plus className="w-4 h-4 mr-1.5" />
                        Add First Item
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : filtered.map(item => {
                const committed = item.committedQuantity || 0;
                const available = item.availableQuantity ?? (item.quantity - committed);
                const isLow = item.isLowStock;
                return (
                  <tr key={item._id} className="border-b border-slate-100 table-row-hover">
                    <td className="p-3 pl-5">
                      <div className="flex items-center gap-2">
                        <Package className={cn('w-4 h-4', isLow ? 'text-red-400' : 'text-emerald-600')} />
                        <span className="text-sm font-medium text-slate-900">{item.name}</span>
                        {isLow && <Badge className="text-[10px] bg-red-100 text-red-500 border-red-200 px-1.5 py-0">Low</Badge>}
                      </div>
                    </td>
                    <td className="p-3 text-xs text-slate-500">{item.category}</td>
                    {/* Total */}
                    <td className="p-3 text-center">
                      <Badge variant="outline" className="text-xs border-slate-200 text-slate-600">
                        {item.quantity} {item.unit}
                      </Badge>
                    </td>
                    {/* Committed */}
                    <td className="p-3 text-center">
                      <Badge variant="outline" className={cn('text-xs', committed > 0 ? 'border-amber-200 text-amber-600 bg-amber-50' : 'border-slate-100 text-slate-400')}>
                        {committed} {item.unit}
                      </Badge>
                    </td>
                    {/* Available */}
                    <td className="p-3 text-center">
                      <Badge variant="outline" className={cn('text-xs font-semibold', isLow ? 'border-red-200 text-red-500 bg-red-50' : 'border-emerald-200 text-emerald-600 bg-emerald-50')}>
                        {available} {item.unit}
                      </Badge>
                    </td>
                    <td className="p-3 text-center text-xs text-slate-500">{item.lowStockThreshold} {item.unit}</td>
                    <td className="p-3 pr-5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-slate-400 hover:text-slate-900" onClick={() => openEdit(item)}>
                          <Edit2 className="w-3 h-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-slate-400 hover:text-red-400" onClick={() => handleDelete(item._id)}>
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ── Add / Edit Dialog ─────────────────────────────────────────── */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="bg-white border-slate-100 text-slate-900 max-w-lg p-0 overflow-hidden">

          {/* Header */}
          <div className={`px-6 pt-6 pb-4 border-b border-slate-100 ${editing ? 'bg-amber-50' : 'bg-emerald-50'}`}>
            <DialogHeader>
              <DialogTitle className="text-base font-bold text-slate-800 flex items-center gap-2">
                {editing
                  ? <><Edit2 className="w-4 h-4 text-amber-500" /> Edit Inventory Item</>
                  : <><Plus className="w-4 h-4 text-emerald-600" /> Add Inventory Item</>
                }
              </DialogTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                {editing ? 'Update stock details for this ingredient.' : 'Add a raw ingredient or supply item to your inventory.'}
              </p>
            </DialogHeader>
          </div>

          <div className="px-6 py-5 space-y-4">

            {/* Name */}
            <div>
              <Label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Item Name *</Label>
              <Input
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Chicken Breast, Basmati Rice, Olive Oil…"
                className="mt-1.5 bg-slate-50 border-slate-200 text-sm focus-visible:ring-emerald-500/20 focus-visible:border-emerald-500"
                autoFocus
              />
            </div>

            {/* Category */}
            <div>
              <Label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Category *</Label>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {['Grains','Meat','Seafood','Dairy','Vegetables','Fruits','Spices','Herbs','Oils','Beverages','Protein','Bakery','Other'].map(cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setForm({ ...form, category: cat })}
                    className={`px-3 py-1 rounded-full text-xs font-medium border transition-all ${
                      form.category === cat
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300 hover:text-emerald-700'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              {/* Custom category input */}
              {!['Grains','Meat','Seafood','Dairy','Vegetables','Fruits','Spices','Herbs','Oils','Beverages','Protein','Bakery','Other'].includes(form.category) && (
                <Input
                  value={form.category}
                  onChange={e => setForm({ ...form, category: e.target.value })}
                  placeholder="Type custom category…"
                  className="mt-2 bg-slate-50 border-slate-200 text-sm"
                />
              )}
            </div>

            {/* Quantity + Unit */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Current Stock</Label>
                <div className="flex items-center mt-1.5 border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, quantity: Math.max(0, form.quantity - 1) })}
                    className="px-3 py-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 text-lg font-bold transition-colors"
                  >−</button>
                  <input
                    type="number"
                    min={0}
                    value={form.quantity}
                    onChange={e => setForm({ ...form, quantity: Math.max(0, Number(e.target.value)) })}
                    className="flex-1 text-center text-sm font-semibold bg-transparent border-0 outline-none text-slate-800 w-0"
                  />
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, quantity: form.quantity + 1 })}
                    className="px-3 py-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 text-lg font-bold transition-colors"
                  >+</button>
                </div>
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Unit</Label>
                <div className="grid grid-cols-3 gap-1 mt-1.5">
                  {['kg','g','litre','ml','pieces','dozen'].map(u => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setForm({ ...form, unit: u })}
                      className={`py-1.5 rounded-lg text-xs font-medium border transition-all ${
                        form.unit === u
                          ? 'bg-slate-800 text-white border-slate-800'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Min Threshold */}
            <div>
              <Label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                Low Stock Alert — warn when available falls below
              </Label>
              <div className="flex items-center gap-3 mt-1.5">
                <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, lowStockThreshold: Math.max(0, form.lowStockThreshold - 1) })}
                    className="px-3 py-2 text-slate-500 hover:bg-slate-100 text-lg font-bold transition-colors"
                  >−</button>
                  <input
                    type="number"
                    min={0}
                    value={form.lowStockThreshold}
                    onChange={e => setForm({ ...form, lowStockThreshold: Math.max(0, Number(e.target.value)) })}
                    className="w-16 text-center text-sm font-semibold bg-transparent border-0 outline-none text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, lowStockThreshold: form.lowStockThreshold + 1 })}
                    className="px-3 py-2 text-slate-500 hover:bg-slate-100 text-lg font-bold transition-colors"
                  >+</button>
                </div>
                <span className="text-sm text-slate-500">{form.unit}</span>
                <span className="text-xs text-slate-400 ml-auto">You&apos;ll get an alert when stock drops below this</span>
              </div>
            </div>

            {/* Preview */}
            {form.name && (
              <div className="bg-slate-50 border border-slate-100 rounded-lg px-4 py-3 text-xs text-slate-500 flex items-center gap-2">
                <Package className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>
                  <span className="font-semibold text-slate-700">{form.name}</span>
                  {form.category && <span> · {form.category}</span>}
                  {' · '}<span className="text-emerald-600 font-medium">{form.quantity} {form.unit}</span>
                  {' in stock · Alert at '}{form.lowStockThreshold} {form.unit}
                </span>
              </div>
            )}

            {/* Save Button */}
            <Button
              onClick={handleSave}
              disabled={!form.name || !form.category}
              className="w-full h-11 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-700 hover:to-teal-600 text-white font-semibold rounded-xl shadow-md shadow-emerald-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {editing ? 'Update Item' : `Add ${form.name || 'Item'} to Inventory`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
