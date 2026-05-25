'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { QrCode, TrendingUp, Table as TableIcon } from 'lucide-react';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as ReTooltip,
  ResponsiveContainer,
} from 'recharts';
import api from '@/lib/api';

const TOOLTIP_STYLE = {
  background: '#110f1e',
  border: '1px solid rgba(16,185,129,0.2)',
  borderRadius: '8px',
  fontSize: 12,
  color: '#cbd5e1',
};

type AnalyticsData = {
  timeline: { _id: string; count: number }[];
  tableStats: { tableNumber: number; tableName: string; count: number }[];
};

export default function QrAnalyticsPage() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchAnalytics = async () => {
      try {
        const { data: res } = await api.get('/restaurant/qr/analytics');
        setData(res);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchAnalytics();
  }, []);

  if (loading) {
    return <div className="p-6 animate-pulse text-slate-400">Loading Analytics...</div>;
  }

  const timelineData = data?.timeline?.map(d => ({ date: d._id, scans: d.count })) || [];
  const tableData = data?.tableStats?.map(d => ({ table: `Table ${d.tableNumber}`, scans: d.count })) || [];
  const totalScans = timelineData.reduce((acc, curr) => acc + curr.scans, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold bg-gradient-to-r from-emerald-500 to-teal-400 bg-clip-text text-transparent">
          QR Scan Analytics
        </h1>
        <p className="text-sm text-slate-500 mt-1">Track customer engagement with your table QR codes.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="bg-white border-slate-200">
          <CardContent className="p-6 flex flex-col items-center justify-center">
            <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mb-4">
              <QrCode className="w-6 h-6" />
            </div>
            <p className="text-3xl font-bold text-slate-900">{totalScans}</p>
            <p className="text-xs text-slate-500 uppercase tracking-widest mt-1">Total Scans</p>
          </CardContent>
        </Card>

        <Card className="md:col-span-2 bg-white border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-500" />
              Scans Over Time
            </CardTitle>
          </CardHeader>
          <CardContent>
            {timelineData.length > 0 ? (
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={timelineData}>
                  <defs>
                    <linearGradient id="qrGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="date" stroke="#cbd5e1" tick={{ fontSize: 10 }} />
                  <YAxis stroke="#cbd5e1" tick={{ fontSize: 11 }} allowDecimals={false} />
                  <ReTooltip contentStyle={TOOLTIP_STYLE} />
                  <Area type="monotone" dataKey="scans" stroke="#10b981" strokeWidth={2} fill="url(#qrGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-sm text-slate-400 py-10 text-center">No scan data available yet.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="bg-white border-slate-200">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
            <TableIcon className="w-4 h-4 text-emerald-500" />
            Most Scanned Tables
          </CardTitle>
        </CardHeader>
        <CardContent>
          {tableData.length > 0 ? (
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={tableData} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis type="number" stroke="#cbd5e1" tick={{ fontSize: 10 }} allowDecimals={false} />
                <YAxis dataKey="table" type="category" stroke="#cbd5e1" tick={{ fontSize: 11 }} />
                <ReTooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: '#f8fafc' }} />
                <Bar dataKey="scans" fill="#10b981" radius={[0, 4, 4, 0]} barSize={20} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
             <p className="text-sm text-slate-400 py-10 text-center">No scan data available yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
