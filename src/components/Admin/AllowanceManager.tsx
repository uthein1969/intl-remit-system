import React, { useState, useMemo } from 'react';
import {
  Wallet,
  Plus,
  Search,
  Edit2,
  Trash2,
  CheckCircle2,
  X,
  Save,
  Info,
  Percent,
  Coins,
} from 'lucide-react';
import { useRemittance } from '../../lib/store';
import { AllowanceCategory, AllowanceCalcType, AllowanceItem } from '../../types';

const CATEGORY_META: Record<
  AllowanceCategory,
  { labelEn: string; labelMm: string; badgeClass: string }
> = {
  EXCHANGE_RATE: {
    labelEn: 'Exchange Rate',
    labelMm: 'ငွေလဲနှုန်း ထပ်ဆောင်း',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  COMMISSION: {
    labelEn: 'Commission',
    labelMm: 'ကော်မရှင် ထောက်ပံ့ကြေး',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  TRANSACTION: {
    labelEn: 'Transaction',
    labelMm: 'ငွေလွှဲ ခွင့်ပြုနှုန်း',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  SERVICE_FEE: {
    labelEn: 'Service Fee',
    labelMm: 'ဝန်ဆောင်ခ လျှော့ပေါ့ခွင့်',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  OTHER: {
    labelEn: 'Other',
    labelMm: 'အခြား',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export const AllowanceManager: React.FC = () => {
  const { db, language, allowances, saveAllowance, deleteAllowance, currentUser } = useRemittance();

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | AllowanceCategory>('ALL');
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<AllowanceItem | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const currencyOptions = useMemo(() => {
    const codes = Array.from(new Set(['ALL', 'MMK', 'USD', 'THB', 'SGD', 'MYR', 'EUR', 'JPY', 'CNY', 'AED', ...db.currencies.map(c => c.code)]));
    return codes;
  }, [db.currencies]);

  const filteredAllowances = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allowances.filter(item => {
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.code.toLowerCase().includes(q) ||
        item.nameEn.toLowerCase().includes(q) ||
        item.nameMm.toLowerCase().includes(q) ||
        item.currency.toLowerCase().includes(q) ||
        (item.note || '').toLowerCase().includes(q)
      );
    });
  }, [allowances, searchQuery, categoryFilter]);

  const activeCount = allowances.filter(a => a.status === 'ACTIVE').length;
  const activeRateCount = allowances.filter(a => a.status === 'ACTIVE' && a.category === 'EXCHANGE_RATE').length;

  const handleOpenAdd = () => {
    const nextNum = allowances.length + 1;
    const today = new Date().toISOString().split('T')[0];
    setEditingItem({
      id: `ALW-${Date.now().toString().slice(-5)}`,
      code: `ALW-${String(nextNum).padStart(3, '0')}`,
      nameEn: '',
      nameMm: '',
      category: 'EXCHANGE_RATE',
      currency: 'USD',
      calcType: 'FIXED',
      amount: 0,
      minLimit: 0,
      maxLimit: 0,
      effectiveDate: today,
      status: 'ACTIVE',
      note: '',
      updatedBy: currentUser.fullName,
    });
    setShowModal(true);
  };

  const handleOpenEdit = (item: AllowanceItem) => {
    setEditingItem({ ...item });
    setShowModal(true);
  };

  const handleToggleStatus = (item: AllowanceItem) => {
    const nextStatus = item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    saveAllowance({ ...item, status: nextStatus, updatedBy: currentUser.fullName });
    showToast(
      language === 'my'
        ? `${item.code} အခြေအနေကို ${nextStatus === 'ACTIVE' ? 'ဖွင့် (Active)' : 'ပိတ် (Inactive)'} ပြောင်းလဲပြီးပါပြီ`
        : `${item.code} status changed to ${nextStatus}`
    );
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || !editingItem.code.trim() || !editingItem.nameEn.trim()) return;
    saveAllowance({
      ...editingItem,
      code: editingItem.code.trim().toUpperCase(),
      nameEn: editingItem.nameEn.trim(),
      nameMm: editingItem.nameMm.trim() || editingItem.nameEn.trim(),
      amount: Number(editingItem.amount) || 0,
      minLimit: editingItem.minLimit !== undefined ? Number(editingItem.minLimit) : undefined,
      maxLimit: editingItem.maxLimit !== undefined ? Number(editingItem.maxLimit) : undefined,
      updatedBy: currentUser.fullName,
    });
    setShowModal(false);
    setEditingItem(null);
    showToast(
      language === 'my'
        ? 'Allowance အချက်အလက်ကို အောင်မြင်စွာ သိမ်းဆည်းပြီးပါပြီ'
        : 'Allowance saved successfully'
    );
  };

  const handleDelete = (id: string) => {
    deleteAllowance(id);
    setDeleteConfirmId(null);
    showToast(language === 'my' ? 'Allowance ကို ပယ်ဖျက်ပြီးပါပြီ' : 'Allowance deleted');
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center space-x-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
              {language === 'my' ? '၁၄။ Allowance သတ်မှတ်ချက်များ (Allowance Setup)' : '14. Allowance Setup'}
            </h3>
            <p className="text-[11px] text-slate-500">
              {language === 'my'
                ? 'ငွေလဲနှုန်း ထပ်ဆောင်း (Rate Allowance)၊ ကော်မရှင်၊ ဝန်ဆောင်ခနှင့် ငွေလွှဲခွင့်ပြုနှုန်းထားများ စီမံခန့်ခွဲရန်'
                : 'Manage exchange rate allowances, commission allowances, service fee discounts, and remittance allowances'}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={language === 'my' ? 'Allowance ရှာဖွေရန်...' : 'Search allowance...'}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white transition-colors"
            />
          </div>
          <button
            type="button"
            onClick={handleOpenAdd}
            className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-blue-700 hover:from-blue-500 hover:to-indigo-600 text-white font-bold text-xs shadow-md shadow-blue-500/20 border border-blue-400/40 transition-all shrink-0 cursor-pointer active:scale-95"
          >
            <Plus className="w-3.5 h-3.5 text-white" />
            <span>{language === 'my' ? 'Allowance အသစ်ထည့်မည်' : 'Add Allowance'}</span>
          </button>
        </div>
      </div>

      {/* Toast Feedback */}
      {toastMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg p-3 text-xs font-semibold flex items-center justify-between shadow-xs">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{toastMsg}</span>
          </div>
          <button onClick={() => setToastMsg(null)} className="text-emerald-500 hover:text-emerald-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Summary Cards & Info Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
          <div>
            <span className="text-[11px] text-slate-500 font-medium block">
              {language === 'my' ? 'စုစုပေါင်း Allowance' : 'Total Allowances'}
            </span>
            <span className="text-lg font-extrabold text-slate-900 font-mono">{allowances.length}</span>
          </div>
          <Wallet className="w-5 h-5 text-amber-600" />
        </div>
        <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between">
          <div>
            <span className="text-[11px] text-emerald-700 font-medium block">
              {language === 'my' ? 'အသုံးပြုနေသော (Active)' : 'Active Rules'}
            </span>
            <span className="text-lg font-extrabold text-emerald-800 font-mono">{activeCount}</span>
          </div>
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
        </div>
        <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200 flex items-center justify-between">
          <div>
            <span className="text-[11px] text-sky-700 font-medium block">
              {language === 'my' ? 'CBM Rate Allowance (Active)' : 'Active CBM Rate Allowances'}
            </span>
            <span className="text-lg font-extrabold text-sky-800 font-mono">{activeRateCount}</span>
          </div>
          <Coins className="w-5 h-5 text-sky-600" />
        </div>
      </div>

      {/* Integration Note with CBM Market Rate */}
      <div className="bg-sky-50 border border-sky-200 rounded-lg p-3 text-xs text-sky-900 flex items-start space-x-2.5">
        <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          {language === 'my'
            ? 'Exchange Rate အမျိုးအစား Allowance ကို Active ဖွင့်ထားပါက Exchange Rates စာမျက်နှာတွင် "CBM Market Rate" ကို On ထားချိန်၌ CBM ဝဘ်ဆိုဒ် API မှ ရရှိသော နှုန်းထားအပေါ် ဤ Allowance ကို အလိုအလျောက် ပေါင်းထည့်တွက်ချက်ပေးမည်ဖြစ်ပါသည်။'
            : 'Active "Exchange Rate" allowances are automatically added on top of live CBM API rates when "CBM Market Rate" auto-update is enabled in Exchange Rates.'}
        </p>
      </div>

      {/* Category Filter Buttons */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {(['ALL', 'EXCHANGE_RATE', 'COMMISSION', 'TRANSACTION', 'SERVICE_FEE', 'OTHER'] as const).map((cat) => {
          const isActive = categoryFilter === cat;
          const label =
            cat === 'ALL'
              ? language === 'my'
                ? 'အားလုံး (All)'
                : 'All Categories'
              : language === 'my'
              ? CATEGORY_META[cat].labelMm
              : CATEGORY_META[cat].labelEn;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-lg font-semibold border transition-colors cursor-pointer ${
                isActive
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Allowances Table */}
      <div className="overflow-x-auto border border-slate-200 rounded-lg shadow-xs">
        <table className="w-full text-left text-xs text-slate-700">
          <thead className="bg-slate-50 text-slate-600 uppercase font-bold border-b border-slate-200 text-[11px]">
            <tr>
              <th className="px-4 py-3">{language === 'my' ? 'ကုဒ် (Code)' : 'Code'}</th>
              <th className="px-4 py-3">{language === 'my' ? 'အမည် (Allowance Name)' : 'Allowance Name'}</th>
              <th className="px-4 py-3">{language === 'my' ? 'အမျိုးအစား' : 'Category'}</th>
              <th className="px-4 py-3">{language === 'my' ? 'ငွေကြေး' : 'Currency'}</th>
              <th className="px-4 py-3">{language === 'my' ? 'ပမာဏ / နှုန်းထား' : 'Amount / Rate'}</th>
              <th className="px-4 py-3">{language === 'my' ? 'အနည်းဆုံး / အများဆုံး' : 'Min / Max Limit'}</th>
              <th className="px-4 py-3">{language === 'my' ? 'အခြေအနေ' : 'Status'}</th>
              <th className="px-4 py-3 text-right">{language === 'my' ? 'လုပ်ဆောင်ချက်' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filteredAllowances.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  {language === 'my' ? 'Allowance အချက်အလက် မရှိသေးပါ' : 'No allowances found'}
                </td>
              </tr>
            ) : (
              filteredAllowances.map((item) => {
                const catMeta = CATEGORY_META[item.category] || CATEGORY_META.OTHER;
                return (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {item.code}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{item.nameEn}</div>
                      {item.nameMm && (
                        <div className="text-[11px] text-slate-500">{item.nameMm}</div>
                      )}
                      {item.note && (
                        <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[260px]" title={item.note}>
                          {item.note}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${catMeta.badgeClass}`}>
                        {language === 'my' ? catMeta.labelMm : catMeta.labelEn}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-slate-800 whitespace-nowrap">
                      {item.currency}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 font-mono font-extrabold text-blue-700 text-xs bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                        {item.calcType === 'PERCENT' ? (
                          <>
                            <Percent className="w-3 h-3" />
                            <span>{item.amount}%</span>
                          </>
                        ) : (
                          <span>
                            {Number(item.amount || 0).toLocaleString()} {item.category === 'EXCHANGE_RATE' ? 'MMK' : item.currency === 'ALL' ? 'MMK' : item.currency}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {(item.minLimit || 0).toLocaleString()} – {(item.maxLimit || 0).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(item)}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                          item.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                        }`}
                        title={language === 'my' ? 'အခြေအနေ ပြောင်းရန် နှိပ်ပါ' : 'Click to toggle Active / Inactive'}
                      >
                        {item.status}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {deleteConfirmId === item.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[10px] font-bold cursor-pointer"
                          >
                            {language === 'my' ? 'ဖျက်မည်' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(null)}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded text-[10px] font-bold cursor-pointer"
                          >
                            {language === 'my' ? 'မဖျက်ပါ' : 'Cancel'}
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded cursor-pointer"
                            title={language === 'my' ? 'ပြင်ဆင်မည်' : 'Edit'}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(item.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                            title={language === 'my' ? 'ဖျက်မည်' : 'Delete'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Allowance Modal */}
      {showModal && editingItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Wallet className="w-4 h-4 text-amber-600" />
                <span>
                  {allowances.some(a => a.id === editingItem.id)
                    ? language === 'my' ? 'Allowance ပြင်ဆင်ရန်' : 'Edit Allowance'
                    : language === 'my' ? 'Allowance အသစ်ထည့်ရန်' : 'Add New Allowance'}
                </span>
              </h4>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'Allowance ကုဒ် (Code)' : 'Allowance Code'} *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingItem.code}
                    onChange={(e) => setEditingItem({ ...editingItem, code: e.target.value })}
                    placeholder="ALW-001"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'အမျိုးအစား (Category)' : 'Category'} *
                  </label>
                  <select
                    value={editingItem.category}
                    onChange={(e) => setEditingItem({ ...editingItem, category: e.target.value as AllowanceCategory })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  >
                    {(Object.keys(CATEGORY_META) as AllowanceCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {language === 'my' ? `${CATEGORY_META[cat].labelMm} (${CATEGORY_META[cat].labelEn})` : CATEGORY_META[cat].labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'အမည် (English)' : 'Allowance Name (English)'} *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingItem.nameEn}
                    onChange={(e) => setEditingItem({ ...editingItem, nameEn: e.target.value })}
                    placeholder="e.g. CBM USD Rate Allowance"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'အမည် (မြန်မာ)' : 'Allowance Name (Myanmar)'}
                  </label>
                  <input
                    type="text"
                    value={editingItem.nameMm}
                    onChange={(e) => setEditingItem({ ...editingItem, nameMm: e.target.value })}
                    placeholder="ဥပမာ - ဗဟိုဘဏ် ငွေလဲနှုန်း ထပ်ဆောင်း"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'ငွေကြေး (Currency)' : 'Currency'}
                  </label>
                  <select
                    value={editingItem.currency}
                    onChange={(e) => setEditingItem({ ...editingItem, currency: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono focus:border-blue-500 focus:bg-white focus:outline-none"
                  >
                    {currencyOptions.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'တွက်ချက်ပုံ (Calculation)' : 'Calculation Type'}
                  </label>
                  <select
                    value={editingItem.calcType}
                    onChange={(e) => setEditingItem({ ...editingItem, calcType: e.target.value as AllowanceCalcType })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  >
                    <option value="FIXED">{language === 'my' ? 'ပုံသေပမာဏ (Fixed Amount)' : 'Fixed Amount'}</option>
                    <option value="PERCENT">{language === 'my' ? 'ရာခိုင်နှုန်း (Percentage %)' : 'Percentage (%)'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'ပမာဏ / နှုန်းထား (Amount)' : 'Allowance Amount'} *
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={editingItem.amount}
                    onChange={(e) => setEditingItem({ ...editingItem, amount: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono font-bold focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'အခြေအနေ (Status)' : 'Status'}
                  </label>
                  <select
                    value={editingItem.status}
                    onChange={(e) => setEditingItem({ ...editingItem, status: e.target.value as 'ACTIVE' | 'INACTIVE' })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'အနည်းဆုံးကန့်သတ်ချက် (Min)' : 'Min Limit'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={editingItem.minLimit ?? 0}
                    onChange={(e) => setEditingItem({ ...editingItem, minLimit: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'အများဆုံးကန့်သတ်ချက် (Max)' : 'Max Limit'}
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={editingItem.maxLimit ?? 0}
                    onChange={(e) => setEditingItem({ ...editingItem, maxLimit: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'စတင်သက်ရောက်သည့်နေ့' : 'Effective Date'}
                  </label>
                  <input
                    type="date"
                    value={editingItem.effectiveDate}
                    onChange={(e) => setEditingItem({ ...editingItem, effectiveDate: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 font-mono focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-slate-600 font-semibold mb-1">
                    {language === 'my' ? 'မှတ်ချက် (Note)' : 'Note'}
                  </label>
                  <input
                    type="text"
                    value={editingItem.note || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, note: e.target.value })}
                    placeholder={language === 'my' ? 'အသေးစိတ်မှတ်ချက်...' : 'Description or policy reference...'}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  {language === 'my' ? 'မလုပ်တော့ပါ' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{language === 'my' ? 'သိမ်းဆည်းမည်' : 'Save Allowance'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
