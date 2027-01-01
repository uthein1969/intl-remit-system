import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  Send, 
  ShieldAlert, 
  ShieldCheck, 
  Calculator, 
  UserCheck2, 
  Building2, 
  FileText, 
  CheckCircle2, 
  AlertCircle,
  Coins,
  Upload,
  User,
  Paperclip,
  MapPin,
  Phone,
  Eye,
  Download,
  Trash2,
  RefreshCw,
  FileCheck,
  X,
  Maximize2,
  Sparkles,
  Receipt,
  Layers,
  Loader2,
  Calendar,
  Clock,
  Search,
  Users,
  Check,
  AlertTriangle,
  Sliders
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useRemittance } from '../../lib/store';
import { RemittanceScope, PayoutMethod, RemittanceTransaction, BlacklistEntry, Customer } from '../../types';
import { VoucherModal } from '../VoucherModal';
import { DobDatePicker, formatToDDMMYYYY } from '../Common/DobDatePicker';
import { DocumentLightboxModal } from '../Common/DocumentLightboxModal';
import { CustomerSearchAutoFill } from './CustomerSearchAutoFill';
import { 
  createSampleMyanmarNrcSvg, 
  createSampleMyanmarNrcBackSvg, 
  createSampleMyanmarPassportSvg,
  createSampleDepositReceiptSvg
} from '../../lib/sampleDocuments';
import { extractNrcInfoFromUpload, scanNrcWithAi, ExtractedNrcInfo } from '../../lib/nrcOcrParser';
import { readFileAsOptimizedDataUrl } from '../../lib/imageCompressor';

export const OutwardEntryView: React.FC = () => {
  const { 
    db, 
    language, 
    t, 
    checkBlacklist, 
    checkExactNrcBlacklist,
    getExchangeRate, 
    getCorridorExchangeRate,
    createOutwardRemittance, 
    currentUser,
    activeBranchId,
    activeCountryCode,
    defaultStatusConfig,
    mtoComplianceLimits,
    getMtoComplianceLimitForCountry,
    calculateSenderMonthlyUsdTotal,
    allowances
  } = useRemittance();

  // Active User / Login Branch & Country context
  const currentBranch = db.branches.find(b => b.id === (activeBranchId || currentUser.branchId)) || db.branches[0];
  const currentCountry = db.countries.find(c => c.code === (activeCountryCode || currentUser.countryCode || currentBranch?.countryCode || 'MM'));
  const userCountryCode = (currentCountry?.code || activeCountryCode || currentUser.countryCode || currentBranch?.countryCode || 'MM').toUpperCase();
  const isMyanmarLogin = userCountryCode === 'MM';

  // Rule: Default Status Check Box in Admin Setup for User Admin Role:
  // If User Login by Other Country, Default is International and Passport.
  // If User Login by Myanmar Country, Default is Domestic and NRC.
  const isDefaultStatusEnabled = (currentUser?.defaultStatusEnabled !== false) &&
    (defaultStatusConfig?.autoCountryDefault !== false) &&
    (defaultStatusConfig?.applyOutwardEntry !== false);

  const initialScope: RemittanceScope = isDefaultStatusEnabled
    ? (isMyanmarLogin ? 'DOMESTIC' : 'INTERNATIONAL')
    : 'INTERNATIONAL';

  const initialIdType: 'NRC' | 'PASSPORT' = isDefaultStatusEnabled
    ? (isMyanmarLogin ? 'NRC' : 'PASSPORT')
    : (isMyanmarLogin ? 'NRC' : 'PASSPORT');

  // Form State
  const [scope, setScope] = useState<RemittanceScope>(initialScope);
  
  // Sender
  const [senderName, setSenderName] = useState('');
  const [senderNameMm, setSenderNameMm] = useState('');
  // Rule: If User Login by Myanmar Country Default is NRC and Login by other country Default is Passport
  const [senderIdType, setSenderIdType] = useState<'NRC' | 'PASSPORT'>(initialIdType);
  const [senderNrc, setSenderNrc] = useState('');
  const [senderPassport, setSenderPassport] = useState('');
  const [senderPhone, setSenderPhone] = useState('');
  const [senderAddress, setSenderAddress] = useState('');
  const [senderCountryCode, setSenderCountryCode] = useState(userCountryCode || 'MM');
  const [senderFatherName, setSenderFatherName] = useState('');
  const [senderDateOfBirth, setSenderDateOfBirth] = useState('');
  const [senderOccupation, setSenderOccupation] = useState('');
  const [senderSourceOfFund, setSenderSourceOfFund] = useState('Salary / Business Income');

  // Sender Document Attachments
  const [senderNrcFrontDoc, setSenderNrcFrontDoc] = useState<{ url?: string; name?: string; type?: string; size?: string } | null>(null);
  const [senderNrcBackDoc, setSenderNrcBackDoc] = useState<{ url?: string; name?: string; type?: string; size?: string } | null>(null);
  const [senderPassportDoc, setSenderPassportDoc] = useState<{ url?: string; name?: string; type?: string; size?: string } | null>(null);
  const [selectedSenderCustomer, setSelectedSenderCustomer] = useState<Customer | null>(null);

  // Receiver
  const [receiverName, setReceiverName] = useState('');
  const [receiverNameMm, setReceiverNameMm] = useState('');
  const [receiverOccupation, setReceiverOccupation] = useState('');
  const [receiverNrc, setReceiverNrc] = useState('');
  const [receiverPassport, setReceiverPassport] = useState('');
  const [receiverDateOfBirth, setReceiverDateOfBirth] = useState('');
  const [receiverFatherName, setReceiverFatherName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [receiverAddress, setReceiverAddress] = useState('');
  const [receiverCountryCode, setReceiverCountryCode] = useState(() => (initialScope === 'DOMESTIC' ? userCountryCode : (userCountryCode === 'MM' ? 'TH' : 'MM')));
  const [selectedReceiverCustomer, setSelectedReceiverCustomer] = useState<Customer | null>(null);

  // Helper for currency-specific default fees
  const getDefaultFees = (currency: string) => {
    switch (currency) {
      case 'THB': return { service: 100, commission: 50 };
      case 'SGD': return { service: 10, commission: 5 };
      case 'MYR': return { service: 15, commission: 5 };
      case 'USD': return { service: 10, commission: 5 };
      case 'MMK':
      default: return { service: 15000, commission: 5000 };
    }
  };

  // Financials
  const initialSourceCurr = userCountryCode === 'MM' ? 'MMK' : (userCountryCode === 'TH' ? 'THB' : (userCountryCode === 'SG' ? 'SGD' : (userCountryCode === 'MY' ? 'MYR' : 'MMK')));
  const initialFees = getDefaultFees(initialSourceCurr);
  const [sourceCurrency, setSourceCurrency] = useState(initialSourceCurr);
  const [targetCurrency, setTargetCurrency] = useState(() => (initialScope === 'DOMESTIC' ? initialSourceCurr : (userCountryCode === 'MM' ? 'THB' : 'MMK')));
  const [sendAmount, setSendAmount] = useState<number>(0);
  const [exchangeRate, setExchangeRate] = useState<number>(() => {
    if (initialScope === 'DOMESTIC') return 1;
    return 134.50;
  });
  const [serviceFee, setServiceFee] = useState<number>(initialFees.service);
  const [commissionFee, setCommissionFee] = useState<number>(initialFees.commission);

  // USD Base Conversion & Allowance (MMK per 1 USD) States
  const activeUsdAllowanceRule = useMemo(() => {
    const list = Array.isArray(allowances) ? allowances : [];
    return (
      list.find(
        a =>
          a.status === 'ACTIVE' &&
          a.category === 'EXCHANGE_RATE' &&
          a.calcType === 'FIXED' &&
          (a.currency || '').toUpperCase() === 'USD'
      ) ||
      list.find(
        a =>
          a.status === 'ACTIVE' &&
          a.category === 'EXCHANGE_RATE' &&
          a.calcType === 'FIXED' &&
          (a.currency || '').toUpperCase() === 'ALL'
      )
    );
  }, [allowances]);

  const configuredUsdAllowancePerUsd = useMemo(() => {
    if (activeUsdAllowanceRule && Number(activeUsdAllowanceRule.amount) > 0) {
      return Number(activeUsdAllowanceRule.amount);
    }
    return 30; // Default 30 MMK per 1 USD allowance
  }, [activeUsdAllowanceRule]);

  const [isUsdBase, setIsUsdBase] = useState<boolean>(false);
  const [usdExchangeRate, setUsdExchangeRate] = useState<number>(34.05);
  const [usdAllowancePerUsd, setUsdAllowancePerUsd] = useState<number>(configuredUsdAllowancePerUsd);

  // Keep allowance per 1 USD synced with Admin Setup Allowance changes
  useEffect(() => {
    setUsdAllowancePerUsd(configuredUsdAllowancePerUsd);
  }, [configuredUsdAllowancePerUsd]);

  // Helper to determine default USD rate for a given target currency
  const getUsdRateForCurrency = useCallback((curr: string): number => {
    if (!curr || curr === 'USD') return 1;
    if (curr === 'MMK') {
      return getCorridorExchangeRate('USD', 'MMK') || 4580;
    }
    // Direct rate in exchange rates
    const directUsd = db.exchangeRates.find(r => 
      ((r.fromCurrency || (r as any).from_currency || '').toUpperCase() === 'USD') &&
      ((r.toCurrency || (r as any).to_currency || '').toUpperCase() === curr.toUpperCase())
    );
    if (directUsd) {
      const val = Number((directUsd as any).transferRate || directUsd.buyRate || 0);
      if (val > 0) return val;
    }

    const revUsd = db.exchangeRates.find(r => 
      ((r.fromCurrency || (r as any).from_currency || '').toUpperCase() === curr.toUpperCase()) &&
      ((r.toCurrency || (r as any).to_currency || '').toUpperCase() === 'USD')
    );
    if (revUsd) {
      const val = Number((revUsd as any).transferRate || revUsd.buyRate || 0);
      if (val > 0) return val >= 1 ? 1 / val : val;
    }

    // Cross-rate via MMK
    const usdMmk = getCorridorExchangeRate('USD', 'MMK') || 4580;
    const currMmk = getCorridorExchangeRate(curr, 'MMK');
    if (currMmk && currMmk > 0) {
      return Number((usdMmk / currMmk).toFixed(4));
    }

    // Fallbacks
    switch (curr.toUpperCase()) {
      case 'THB': return 34.05;
      case 'SGD': return 1.31;
      case 'MYR': return 4.32;
      case 'EUR': return 0.92;
      case 'GBP': return 0.77;
      case 'JPY': return 155.0;
      case 'CNY': return 7.25;
      default: return 1;
    }
  }, [db.exchangeRates, getCorridorExchangeRate]);

  // Synchronize USD rate when targetCurrency changes
  useEffect(() => {
    if (targetCurrency) {
      setUsdExchangeRate(getUsdRateForCurrency(targetCurrency));
    }
  }, [targetCurrency, getUsdRateForCurrency]);
  
  // Track currency to auto-adjust default fees
  const prevSourceCurrencyRef = useRef(sourceCurrency);
  useEffect(() => {
    if (prevSourceCurrencyRef.current !== sourceCurrency) {
      prevSourceCurrencyRef.current = sourceCurrency;
      const fees = getDefaultFees(sourceCurrency);
      setServiceFee(fees.service);
      setCommissionFee(fees.commission);
    }
  }, [sourceCurrency]);
  
  // Method & Purpose
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>('CASH_PICKUP');
  const [payoutBankName, setPayoutBankName] = useState('');
  const [payoutAccountNumber, setPayoutAccountNumber] = useState('');
  const [purposeId, setPurposeId] = useState('PUR-001');
  const [partnerCompanyId, setPartnerCompanyId] = useState('CMP-005');
  const [sendingBranchId, setSendingBranchId] = useState<string>(() => {
    const userCountry = currentUser.countryCode || activeCountryCode || 'MM';
    const assignedBranch = currentUser.branchId || activeBranchId;
    const branchObj = db.branches.find(b => b.id === assignedBranch);
    if (branchObj && branchObj.countryCode === userCountry) return assignedBranch;
    const countryBranch = db.branches.find(b => b.countryCode === userCountry);
    return countryBranch?.id || assignedBranch || 'BR-001';
  });
  const [payoutBranchId, setPayoutBranchId] = useState<string>(() => {
    const otherBranch = db.branches.find(b => b.countryCode === 'MM' && b.id !== (activeBranchId || currentUser.branchId || 'BR-001'));
    return otherBranch?.id || 'BR-002';
  });

  useEffect(() => {
    const userCountry = currentUser.countryCode || activeCountryCode || 'MM';
    const curBranchObj = db.branches.find(b => b.id === sendingBranchId);
    if (!curBranchObj || curBranchObj.countryCode !== userCountry) {
      const assignedBranch = currentUser.branchId || activeBranchId;
      const targetBranch = (assignedBranch && db.branches.find(b => b.id === assignedBranch && b.countryCode === userCountry)?.id)
        || db.branches.find(b => b.countryCode === userCountry)?.id;
      if (targetBranch) {
        setSendingBranchId(targetBranch);
      }
    } else if (activeBranchId && db.branches.some(b => b.id === activeBranchId && b.countryCode === userCountry)) {
      setSendingBranchId(activeBranchId);
    }
    if (payoutBranchId === sendingBranchId) {
      const nextOther = db.branches.find(b => b.countryCode === 'MM' && b.id !== sendingBranchId);
      if (nextOther) setPayoutBranchId(nextOther.id);
    }
  }, [activeBranchId, currentUser.branchId, currentUser.countryCode, activeCountryCode, db.branches, sendingBranchId]);

  // Sync default sender ID type and scope according to user login country & admin configuration:
  // If User Login by Myanmar Country Default is Domestic and NRC; Other Country Default is International and Passport
  useEffect(() => {
    if (isDefaultStatusEnabled) {
      const defaultScope: RemittanceScope = isMyanmarLogin ? 'DOMESTIC' : 'INTERNATIONAL';
      const defaultType: 'NRC' | 'PASSPORT' = isMyanmarLogin ? 'NRC' : 'PASSPORT';
      setScope(defaultScope);
      setSenderIdType(defaultType);
      setSenderCountryCode(userCountryCode);
      if (defaultScope === 'DOMESTIC') {
        setReceiverCountryCode(userCountryCode);
        setSourceCurrency('MMK');
        setTargetCurrency('MMK');
      } else {
        setReceiverCountryCode(userCountryCode === 'MM' ? 'TH' : 'MM');
        setSourceCurrency(userCountryCode === 'TH' ? 'THB' : (userCountryCode === 'SG' ? 'SGD' : (userCountryCode === 'MY' ? 'MYR' : 'MMK')));
        setTargetCurrency(userCountryCode === 'MM' ? 'THB' : 'MMK');
      }
    }
  }, [userCountryCode, currentUser.id, isMyanmarLogin, isDefaultStatusEnabled]);

  const handleScopeChange = (newScope: RemittanceScope) => {
    setScope(newScope);
    if (newScope === 'DOMESTIC') {
      const recCountry = userCountryCode === 'MM' ? 'MM' : userCountryCode;
      setReceiverCountryCode(recCountry);
      setTargetCurrency('MMK');
      const otherBranch = db.branches.find(b => b.countryCode === recCountry && b.id !== sendingBranchId) || db.branches.find(b => b.id !== sendingBranchId);
      if (otherBranch) setPayoutBranchId(otherBranch.id);
    } else {
      const targetCountry = userCountryCode === 'MM' ? 'TH' : 'MM';
      setReceiverCountryCode(targetCountry);
      setTargetCurrency(userCountryCode === 'MM' ? 'THB' : 'MMK');
      const targetBranch = db.branches.find(b => b.countryCode === targetCountry && b.id !== sendingBranchId) || db.branches.find(b => b.id !== sendingBranchId);
      if (targetBranch) setPayoutBranchId(targetBranch.id);
    }
  };

  const handleApplyCountryDefaultStatus = () => {
    const defaultScope: RemittanceScope = isMyanmarLogin ? 'DOMESTIC' : 'INTERNATIONAL';
    const defaultIdType: 'NRC' | 'PASSPORT' = isMyanmarLogin ? 'NRC' : 'PASSPORT';
    setScope(defaultScope);
    setSenderIdType(defaultIdType);
    setSenderCountryCode(userCountryCode);
    if (defaultScope === 'DOMESTIC') {
      setReceiverCountryCode(userCountryCode);
      setSourceCurrency('MMK');
      setTargetCurrency('MMK');
    } else {
      setReceiverCountryCode(userCountryCode === 'MM' ? 'TH' : 'MM');
      setSourceCurrency(userCountryCode === 'TH' ? 'THB' : (userCountryCode === 'SG' ? 'SGD' : (userCountryCode === 'MY' ? 'MYR' : 'MMK')));
      setTargetCurrency(userCountryCode === 'MM' ? 'THB' : 'MMK');
    }
    setUploadFeedback({
      message: language === 'my'
        ? `မူရင်းသတ်မှတ်ချက် အောင်မြင်စွာ သတ်မှတ်ပြီးပါပြီ- ${defaultScope === 'DOMESTIC' ? 'ပြည်တွင်း (Domestic)' : 'နိုင်ငံတကာ (International)'} နှင့် ${defaultIdType === 'NRC' ? 'မှတ်ပုံတင် (NRC)' : 'နိုင်ငံကူးလက်မှတ် (Passport)'}`
        : `Applied Default Status: ${defaultScope} & ${defaultIdType} (${isMyanmarLogin ? 'Myanmar Login' : 'Other Country Login'})`
    });
    setTimeout(() => setUploadFeedback(null), 4000);
  };
  const [senderNote, setSenderNote] = useState('');

  // Transaction Date & Time (User Request #1: Form အပေါ်ပိုင်းမှာ Date Time ဖော်ပြရန်)
  const getLocalDateTimeString = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
  };

  const [entryDateTime, setEntryDateTime] = useState<string>(getLocalDateTimeString);
  const [liveCurrentTime, setLiveCurrentTime] = useState<string>(() => new Date().toLocaleTimeString());

  useEffect(() => {
    const timer = setInterval(() => {
      setLiveCurrentTime(new Date().toLocaleTimeString());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleResetToCurrentTime = () => {
    setEntryDateTime(getLocalDateTimeString());
  };
  
  // Purpose & Routing Details: Proof Attachment Category & Documents
  const [proofCategory, setProofCategory] = useState<'DEPOSIT_RECEIPT' | 'CUSTOM'>('DEPOSIT_RECEIPT');
  const [proofDocumentName, setProofDocumentName] = useState('');
  const [depositReceiptDoc, setDepositReceiptDoc] = useState<{ url?: string; name?: string; type?: string; size?: string } | null>(null);
  const [customProofDoc, setCustomProofDoc] = useState<{ url?: string; name?: string; type?: string; size?: string } | null>(null);

  // Lightbox Preview Modal State
  const [lightboxDoc, setLightboxDoc] = useState<{
    isOpen: boolean;
    title: string;
    url?: string;
    name?: string;
    type?: string;
    size?: string;
    idNumber?: string;
    sender?: string;
  } | null>(null);

  // User notification / feedback banner
  const [uploadFeedback, setUploadFeedback] = useState<{ message: string; type?: string } | null>(null);
  const [nrcOcrResult, setNrcOcrResult] = useState<ExtractedNrcInfo | null>(null);
  const [isScanningNrc, setIsScanningNrc] = useState(false);
  // OCR Checkbox Toggle: Default is unchecked (false), OCR function only works when checked (true)
  const [isOcrEnabled, setIsOcrEnabled] = useState<boolean>(false);

  // Compliance Screening Matches
  const [senderMatch, setSenderMatch] = useState<BlacklistEntry | null>(null);
  const [receiverMatch, setReceiverMatch] = useState<BlacklistEntry | null>(null);

  // Submission & Voucher preview
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdTx, setCreatedTx] = useState<RemittanceTransaction | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  // Recalculate exchange rate when currencies or scope change
  useEffect(() => {
    if (scope === 'DOMESTIC' || sourceCurrency === targetCurrency) {
      setExchangeRate(1);
      return;
    }

    const rate = getCorridorExchangeRate(sourceCurrency, targetCurrency);
    setExchangeRate(rate > 0 ? rate : 134.50);
  }, [scope, sourceCurrency, targetCurrency, getCorridorExchangeRate]);

  // Adjust default country and currency when scope changes
  useEffect(() => {
    if (scope === 'DOMESTIC') {
      const domesticCur = userCountryCode === 'MM' ? 'MMK' : (userCountryCode === 'TH' ? 'THB' : (userCountryCode === 'SG' ? 'SGD' : (userCountryCode === 'MY' ? 'MYR' : 'MMK')));
      setReceiverCountryCode(userCountryCode === 'MM' ? 'MM' : userCountryCode);
      setTargetCurrency(domesticCur);
      setSourceCurrency(domesticCur);
      setExchangeRate(1);
    } else {
      if (userCountryCode === 'MM') {
        setReceiverCountryCode('TH');
        setSourceCurrency('MMK');
        setTargetCurrency('THB');
      } else {
        setReceiverCountryCode('MM');
        setSourceCurrency(userCountryCode === 'TH' ? 'THB' : (userCountryCode === 'SG' ? 'SGD' : (userCountryCode === 'MY' ? 'MYR' : 'USD')));
        setTargetCurrency('MMK');
      }
    }
  }, [scope, userCountryCode]);

  // Real-time screening on sender NRC for CRITICAL Blacklist (Strictly exact NRC match only)
  // If backspace is pressed or any number is changed, does NOT show "FLAGGED" label
  useEffect(() => {
    if (!senderNrc || senderIdType !== 'NRC') {
      setSenderMatch(null);
      return;
    }
    const match = checkExactNrcBlacklist(senderNrc, 'CRITICAL');
    setSenderMatch(match);
  }, [senderNrc, senderIdType, checkExactNrcBlacklist]);

  // Real-time screening on receiver NRC for CRITICAL Blacklist (Strictly exact NRC match only)
  // If backspace is pressed or any number is changed, does NOT show "FLAGGED" label
  useEffect(() => {
    if (!receiverNrc) {
      setReceiverMatch(null);
      return;
    }
    const match = checkExactNrcBlacklist(receiverNrc, 'CRITICAL');
    setReceiverMatch(match);
  }, [receiverNrc, checkExactNrcBlacklist]);

  // Calculations
  const baseReceiveAmount = (() => {
    const amt = Number(sendAmount || 0);
    const rate = Number(exchangeRate || 0);
    if (amt <= 0 || rate <= 0) return 0;

    if (sourceCurrency === targetCurrency) {
      return Number(amt.toFixed(2));
    }

    if (sourceCurrency === 'MMK' && targetCurrency !== 'MMK') {
      // MMK to foreign (e.g. MMK to THB):
      // Rate is quoted in MMK per 1 foreign currency unit (e.g. 134.50 MMK per THB)
      // So receiveAmount in THB = SendAmount / Rate
      if (rate >= 1) {
        return Number((amt / rate).toFixed(2));
      } else {
        return Number((amt * rate).toFixed(2));
      }
    }

    if (sourceCurrency !== 'MMK' && targetCurrency === 'MMK') {
      // Foreign to MMK (e.g. THB to MMK):
      // Rate is quoted in MMK per 1 foreign currency unit (e.g. 134.50 MMK per THB)
      // So receiveAmount in MMK = SendAmount * Rate
      if (rate >= 1) {
        return Number((amt * rate).toFixed(2));
      } else {
        // Defensive: if reciprocal (e.g. 0.007547) was somehow entered, invert to proper MMK value
        return Number((amt / rate).toFixed(2));
      }
    }

    // Cross-currency
    return Number((amt * rate).toFixed(2));
  })();

  // USD Base Calculations (based on Base Receive Amount before allowance)
  const calculatedUsdAmount = useMemo(() => {
    if (!isUsdBase) return 0;
    const recv = Number(baseReceiveAmount || 0);
    if (recv <= 0) return 0;
    if (targetCurrency === 'USD') return Number(recv.toFixed(2));

    if (targetCurrency === 'MMK') {
      const rate = usdExchangeRate > 0 ? usdExchangeRate : 4580;
      return Number((recv / rate).toFixed(2));
    }

    if (usdExchangeRate > 0) {
      return Number((recv / usdExchangeRate).toFixed(2));
    }
    return 0;
  }, [isUsdBase, baseReceiveAmount, targetCurrency, usdExchangeRate]);

  // USD Allowance Amount (MMK) = USD Equivalent * Allowance per 1 USD (when USD Base is checked & target is MMK)
  const calculatedUsdAllowanceAmount = useMemo(() => {
    if (!isUsdBase || targetCurrency !== 'MMK') return 0;
    const ratePerUsd = Number(usdAllowancePerUsd || 0);
    if (calculatedUsdAmount <= 0 || ratePerUsd <= 0) return 0;
    return Number((calculatedUsdAmount * ratePerUsd).toFixed(2));
  }, [isUsdBase, targetCurrency, calculatedUsdAmount, usdAllowancePerUsd]);

  // Final Receive Amount = Base Receive Amount + USD Allowance Amount (when USD Base is checked)
  const calculatedReceiveAmount = useMemo(() => {
    return Number((Number(baseReceiveAmount || 0) + Number(calculatedUsdAllowanceAmount || 0)).toFixed(2));
  }, [baseReceiveAmount, calculatedUsdAllowanceAmount]);

  const calculatedUsdServiceFee = useMemo(() => {
    if (!isUsdBase) return 0;
    const totalFee = Number(serviceFee || 0) + Number(commissionFee || 0);
    if (totalFee <= 0) return 0;
    if (sourceCurrency === 'USD') return Number(totalFee.toFixed(2));
    if (sourceCurrency === 'MMK') {
      const usdMmk = getCorridorExchangeRate('USD', 'MMK') || 4580;
      return Number((totalFee / usdMmk).toFixed(2));
    }
    if (usdExchangeRate > 0) {
      return Number((totalFee / usdExchangeRate).toFixed(2));
    }
    return 0;
  }, [isUsdBase, serviceFee, commissionFee, sourceCurrency, usdExchangeRate, getCorridorExchangeRate]);

  const totalPayableAmount = Number(sendAmount) + Number(serviceFee) + Number(commissionFee);

  // MTO & Inward Domestic Myanmar Compliance Limits Calculations
  const activeComplianceLimit = useMemo(() => {
    return getMtoComplianceLimitForCountry(senderCountryCode, sourceCurrency);
  }, [senderCountryCode, sourceCurrency, getMtoComplianceLimitForCountry, mtoComplianceLimits]);

  // Is Remittance From International to Domestic (e.g. Sender Thailand -> Domestic Myanmar)
  const isInternationalToDomestic = scope === 'INTERNATIONAL' || 
    (senderCountryCode !== 'MM' && (receiverCountryCode === 'MM' || targetCurrency === 'MMK')) ||
    (targetCurrency === 'MMK' && sourceCurrency !== 'MMK');

  // Effective Base USD Amount (calculated in real-time whether isUsdBase checkbox is ticked or not)
  const effectiveUsdAmount = useMemo(() => {
    if (isUsdBase && calculatedUsdAmount > 0) return calculatedUsdAmount;
    const recv = Number(calculatedReceiveAmount || 0);
    const sendAmt = Number(sendAmount || 0);
    if (recv <= 0 && sendAmt <= 0) return 0;
    if (sourceCurrency === 'USD') return Number(sendAmt.toFixed(2));
    if (targetCurrency === 'USD') return Number(recv.toFixed(2));

    if (targetCurrency === 'MMK') {
      const rate = usdExchangeRate > 0 ? usdExchangeRate : (getCorridorExchangeRate('USD', 'MMK') || 4580);
      return Number((recv / rate).toFixed(2));
    }

    if (usdExchangeRate > 0) {
      return Number((recv / usdExchangeRate).toFixed(2));
    }
    return 0;
  }, [isUsdBase, calculatedUsdAmount, calculatedReceiveAmount, sendAmount, sourceCurrency, targetCurrency, usdExchangeRate, getCorridorExchangeRate]);

  // Monthly accumulated USD for sender and/or beneficiary
  const monthlyStats = useMemo(() => {
    return calculateSenderMonthlyUsdTotal({
      nrc: senderNrc || receiverNrc,
      passport: senderPassport || receiverPassport,
      phone: senderPhone || receiverPhone,
      customerCode: selectedSenderCustomer?.customerCode || selectedReceiverCustomer?.customerCode
    });
  }, [senderNrc, receiverNrc, senderPassport, receiverPassport, senderPhone, receiverPhone, selectedSenderCustomer, selectedReceiverCustomer, calculateSenderMonthlyUsdTotal, db.transactions]);

  const usedMonthlyUsd = monthlyStats.monthlyTotalUsd;
  const projectedMonthlyUsd = Number((usedMonthlyUsd + effectiveUsdAmount).toFixed(2));

  // Compliance Limits
  const mtoLimitCap = activeComplianceLimit?.mtoMaxLimitPerTx || 100000;
  const mtoAvailableUnderLimit = Math.max(0, mtoLimitCap - Number(sendAmount || 0));
  const isMtoTxExceeded = (activeComplianceLimit?.active !== false) && Number(sendAmount || 0) > mtoLimitCap;
  const mtoExceededBy = isMtoTxExceeded ? Number(sendAmount || 0) - mtoLimitCap : 0;

  const inwardUsdTxCap = activeComplianceLimit?.inwardMaxUsdPerTx || 5000;
  const inwardUsdTxAvailable = Math.max(0, inwardUsdTxCap - effectiveUsdAmount);
  const isUsdTxExceeded = (activeComplianceLimit?.active !== false) && effectiveUsdAmount > inwardUsdTxCap;
  const usdTxExceededBy = isUsdTxExceeded ? effectiveUsdAmount - inwardUsdTxCap : 0;

  const inwardUsdMonthlyCap = activeComplianceLimit?.inwardMaxUsdPerMonth || 25000;
  const inwardUsdMonthlyAvailable = Math.max(0, inwardUsdMonthlyCap - projectedMonthlyUsd);
  const isUsdMonthlyExceeded = (activeComplianceLimit?.active !== false) && projectedMonthlyUsd > inwardUsdMonthlyCap;
  const usdMonthlyExceededBy = isUsdMonthlyExceeded ? projectedMonthlyUsd - inwardUsdMonthlyCap : 0;

  const isAnyComplianceLimitExceeded = isInternationalToDomestic && (isMtoTxExceeded || isUsdTxExceeded || isUsdMonthlyExceeded);

  // Quick Action: Set to Max MTO Limit
  const handleSetMaxMtoLimit = () => {
    setSendAmount(mtoLimitCap);
  };

  // Quick Action: Set to Max Domestic USD Limit ($5,000 USD)
  const handleSetMaxUsdLimit = () => {
    if (sourceCurrency === 'USD') {
      setSendAmount(inwardUsdTxCap);
      return;
    }
    const usdMmk = (targetCurrency === 'MMK') ? (usdExchangeRate > 0 ? usdExchangeRate : 4580) : usdExchangeRate;
    const exRate = Number(exchangeRate || 0);
    if (exRate > 0 && usdMmk > 0) {
      if (sourceCurrency !== 'MMK' && targetCurrency === 'MMK') {
        const neededSend = Number(((inwardUsdTxCap * usdMmk) / exRate).toFixed(2));
        setSendAmount(neededSend);
      } else if (sourceCurrency === 'MMK' && targetCurrency !== 'MMK') {
        const neededSend = Number((inwardUsdTxCap * usdMmk * exRate).toFixed(0));
        setSendAmount(neededSend);
      } else {
        setSendAmount(mtoLimitCap);
      }
    } else {
      setSendAmount(mtoLimitCap);
    }
  };

  // Quick fill & auto-fill sender customer data from customer_profiles
  const handleSelectSenderCustomer = (custOrId: string | Customer) => {
    let cust: Customer | undefined;
    if (typeof custOrId === 'string') {
      cust = db.customers.find(c => c.id === custOrId);
    } else {
      cust = custOrId;
    }
    if (cust) {
      setSelectedSenderCustomer(cust);
      setSenderName(cust.fullNameEn || '');
      setSenderNameMm(cust.fullNameMm || '');
      setSenderNrc(cust.nrcNumber || '');
      setSenderPassport(cust.passportNumber || cust.passbookNumber || '');
      setSenderPhone(cust.phone || '');
      setSenderAddress(cust.address || '');
      if (cust.fatherName) setSenderFatherName(cust.fatherName);
      if (cust.occupation) setSenderOccupation(cust.occupation);
      if (cust.dateOfBirth || cust.dob) setSenderDateOfBirth(formatToDDMMYYYY(cust.dateOfBirth || cust.dob));
      if (cust.passportNumber && !cust.nrcNumber) {
        setSenderIdType('PASSPORT');
      } else if (cust.nrcNumber && !cust.passportNumber) {
        setSenderIdType('NRC');
      } else {
        setSenderIdType(isMyanmarLogin ? 'NRC' : 'PASSPORT');
      }
    }
  };

  const handleClearSenderCustomer = () => {
    setSelectedSenderCustomer(null);
    setSenderName('');
    setSenderNameMm('');
    setSenderNrc('');
    setSenderPassport('');
    setSenderPhone('');
    setSenderAddress('');
    setSenderFatherName('');
    setSenderOccupation('');
    setSenderDateOfBirth('');
  };

  // Quick fill & auto-fill receiver customer data from customer_profiles
  const handleSelectReceiverCustomer = (custOrId: string | Customer) => {
    let cust: Customer | undefined;
    if (typeof custOrId === 'string') {
      cust = db.customers.find(c => c.id === custOrId);
    } else {
      cust = custOrId;
    }
    if (cust) {
      setSelectedReceiverCustomer(cust);
      setReceiverName(cust.fullNameEn || '');
      setReceiverNameMm(cust.fullNameMm || '');
      setReceiverOccupation(cust.occupation || '');
      setReceiverNrc(cust.nrcNumber || cust.passportNumber || cust.passbookNumber || '');
      setReceiverPassport(cust.passportNumber || cust.passbookNumber || '');
      setReceiverDateOfBirth(cust.dateOfBirth || cust.dob ? formatToDDMMYYYY(cust.dateOfBirth || cust.dob) : '');
      setReceiverFatherName(cust.fatherName || '');
      setReceiverPhone(cust.phone || '');
      setReceiverAddress(cust.address || '');
    }
  };

  const handleClearReceiverCustomer = () => {
    setSelectedReceiverCustomer(null);
    setReceiverName('');
    setReceiverNameMm('');
    setReceiverOccupation('');
    setReceiverNrc('');
    setReceiverPassport('');
    setReceiverDateOfBirth('');
    setReceiverFatherName('');
    setReceiverPhone('');
    setReceiverAddress('');
  };

  // Inline suggestions for Sender Name (search by contain from customer_profiles)
  const senderNameSuggestions = useMemo(() => {
    if (selectedSenderCustomer || !senderName.trim() || senderName.trim().length < 2) return [];
    const q = senderName.trim().toLowerCase();
    return db.customers.filter(c => 
      c.fullNameEn?.toLowerCase().includes(q) || 
      c.fullNameMm?.toLowerCase().includes(q) ||
      c.phone?.toLowerCase().includes(q) ||
      c.nrcNumber?.toLowerCase().includes(q)
    ).slice(0, 5);
  }, [senderName, selectedSenderCustomer, db.customers]);

  // Inline suggestions for Receiver Name (search by contain from customer_profiles)
  const receiverNameSuggestions = useMemo(() => {
    if (selectedReceiverCustomer || !receiverName.trim() || receiverName.trim().length < 2) return [];
    const q = receiverName.trim().toLowerCase();
    return db.customers.filter(c => 
      c.fullNameEn?.toLowerCase().includes(q) || 
      c.fullNameMm?.toLowerCase().includes(q) ||
      c.phone?.toLowerCase().includes(q) ||
      c.nrcNumber?.toLowerCase().includes(q)
    ).slice(0, 5);
  }, [receiverName, selectedReceiverCustomer, db.customers]);

  // Helper to generate sample Front NRC
  const handleAttachSampleNrcFront = () => {
    const nrcVal = senderNrc || '12/BAHANA(N)184920';
    const nameMmVal = senderNameMm || 'ဦးဇော်ဝင်းထက်';
    const nameEnVal = senderName || 'U ZAW WIN HTET';
    const dobVal = formatToDDMMYYYY(senderDateOfBirth) || '14/07/1988';
    const fatherVal = senderFatherName || 'U TIN AUNG';
    const url = createSampleMyanmarNrcSvg(nrcVal, nameMmVal, nameEnVal, dobVal, fatherVal);
    const name = `NRC_Front_${nameEnVal.replace(/\s+/g, '_')}_${nrcVal.replace(/[^a-zA-Z0-9]/g, '_')}.svg`;
    const doc = { url, name, type: 'image/svg+xml', size: '18.4 KB' };
    setSenderNrcFrontDoc(doc);
    setSenderIdType('NRC');

    if (isOcrEnabled) {
      if (!senderName) setSenderName(nameEnVal);
      if (!senderNameMm) setSenderNameMm(nameMmVal);
      if (!senderNrc) setSenderNrc(nrcVal);
      if (!senderFatherName) setSenderFatherName(fatherVal);
      if (!senderDateOfBirth) setSenderDateOfBirth(dobVal);

      setNrcOcrResult({
        nameEn: nameEnVal,
        nameMm: nameMmVal,
        nrcNumber: nrcVal,
        fatherName: fatherVal,
        dob: dobVal,
        confidence: 99,
        method: 'SVG_TEXT',
        extractedFields: ['nrcNumber', 'nameEn', 'nameMm', 'fatherName', 'dob']
      });

      setUploadFeedback({
        message: language === 'my'
          ? `✨ [OCR ON] မှတ်ပုံတင်မှ အမည် (${nameEnVal}) နှင့် မှတ်ပုံတင်နံပတ် (${nrcVal}) ကို Auto ဖတ်ရှုဖော်ပြပြီးပါပြီ`
          : `✨ [OCR ON] Auto-populated Name (${nameEnVal}) and NRC (${nrcVal}) from NRC Card`
      });
      setTimeout(() => setUploadFeedback(null), 6000);
    } else {
      setNrcOcrResult(null);
      setUploadFeedback({
        message: language === 'my'
          ? `မှတ်ပုံတင် အရှေ့ခြမ်း (NRC Front) အောင်မြင်စွာ ပူးတွဲပြီးပါပြီ (OCR အမှန်ခြစ် ဖြုတ်ထားပါသည်)`
          : `Successfully attached Sender NRC Card (Front) without OCR (OCR is unchecked)`
      });
      setTimeout(() => setUploadFeedback(null), 5000);
    }
  };

  // Helper to generate sample Back NRC
  const handleAttachSampleNrcBack = () => {
    const occupationVal = senderOccupation || 'ကုမ္ပဏီဝန်ထမ်း (Company Staff)';
    const addressVal = senderAddress || 'အမှတ် (၁၂)၊ ဗဟန်းလမ်း၊ ဗဟန်းမြို့နယ်၊ ရန်ကုန်';
    const url = createSampleMyanmarNrcBackSvg(occupationVal, addressVal);
    const name = `NRC_Back_${(senderName || 'Sender').replace(/\s+/g, '_')}_${(senderNrc || 'Card').replace(/[^a-zA-Z0-9]/g, '_')}.svg`;
    const doc = { url, name, type: 'image/svg+xml', size: '16.2 KB' };
    setSenderNrcBackDoc(doc);
    setUploadFeedback({
      message: language === 'my'
        ? `မှတ်ပုံတင် အနောက်ခြမ်း (NRC Back) အောင်မြင်စွာ ပူးတွဲပြီးပါပြီ`
        : `Successfully attached Sender NRC Card (Back)`
    });
    setTimeout(() => setUploadFeedback(null), 5000);
  };

  // Helper to attach Both Front & Back NRC at once
  const handleAttachBothNrc = () => {
    const nrcVal = senderNrc || '12/BAHANA(N)184920';
    const nameMmVal = senderNameMm || 'ဦးဇော်ဝင်းထက်';
    const nameEnVal = senderName || 'U ZAW WIN HTET';
    const dobVal = formatToDDMMYYYY(senderDateOfBirth) || '14/07/1988';
    const fatherVal = senderFatherName || 'U TIN AUNG';
    const occupationVal = senderOccupation || 'ကုမ္ပဏီဝန်ထမ်း (Company Staff)';
    const addressVal = senderAddress || 'အမှတ် (၁၂)၊ ဗဟန်းလမ်း၊ ဗဟန်းမြို့နယ်၊ ရန်ကုန်';

    const frontUrl = createSampleMyanmarNrcSvg(nrcVal, nameMmVal, nameEnVal, dobVal, fatherVal);
    const frontName = `NRC_Front_${nameEnVal.replace(/\s+/g, '_')}_${nrcVal.replace(/[^a-zA-Z0-9]/g, '_')}.svg`;
    setSenderNrcFrontDoc({ url: frontUrl, name: frontName, type: 'image/svg+xml', size: '18.4 KB' });

    const backUrl = createSampleMyanmarNrcBackSvg(occupationVal, addressVal);
    const backName = `NRC_Back_${nameEnVal.replace(/\s+/g, '_')}_${nrcVal.replace(/[^a-zA-Z0-9]/g, '_')}.svg`;
    setSenderNrcBackDoc({ url: backUrl, name: backName, type: 'image/svg+xml', size: '16.2 KB' });
    setSenderIdType('NRC');

    if (isOcrEnabled) {
      setSenderName(nameEnVal);
      setSenderNameMm(nameMmVal);
      setSenderNrc(nrcVal);
      if (!senderFatherName) setSenderFatherName(fatherVal);
      if (!senderDateOfBirth) setSenderDateOfBirth(dobVal);
      if (!senderAddress) setSenderAddress(addressVal);

      setNrcOcrResult({
        nameEn: nameEnVal,
        nameMm: nameMmVal,
        nrcNumber: nrcVal,
        fatherName: fatherVal,
        dob: dobVal,
        address: addressVal,
        confidence: 99,
        method: 'SVG_TEXT',
        extractedFields: ['nrcNumber', 'nameEn', 'nameMm', 'fatherName', 'dob', 'address']
      });

      setUploadFeedback({
        message: language === 'my'
          ? `✨ [OCR ON] မှတ်ပုံတင် (ရှေ့/နောက်) ပူးတွဲပြီး အမည် (${nameEnVal}) နှင့် မှတ်ပုံတင်နံပတ် (${nrcVal}) အား Auto တန်းပြီးဖော်ပြပြီးပါပြီ`
          : `✨ [OCR ON] Attached both sides & auto-populated Name (${nameEnVal}) and NRC (${nrcVal})`
      });
      setTimeout(() => setUploadFeedback(null), 7000);
    } else {
      setNrcOcrResult(null);
      setUploadFeedback({
        message: language === 'my'
          ? `မှတ်ပုံတင် ရှေ့/နောက် (NRC Both) အောင်မြင်စွာ ပူးတွဲပြီးပါပြီ (OCR အမှန်ခြစ် ဖြုတ်ထားသဖြင့် ဖိုင်သာ ပူးတွဲပါသည်)`
          : `Attached both NRC files without OCR parsing (OCR is unchecked)`
      });
      setTimeout(() => setUploadFeedback(null), 5000);
    }
  };

  // Helper to generate sample Passport
  const handleAttachSamplePassport = () => {
    const passNo = senderPassport || 'MA-918234';
    const nameEnVal = senderName || 'U ZAW WIN HTET';
    const dobVal = formatToDDMMYYYY(senderDateOfBirth) || '14/07/1988';
    const url = createSampleMyanmarPassportSvg(passNo, nameEnVal, dobVal);
    const name = `Passport_${(senderName || 'Sender').replace(/\s+/g, '_')}_${passNo}.svg`;
    const doc = { url, name, type: 'image/svg+xml', size: '24.1 KB' };
    setSenderPassportDoc(doc);
    setSenderIdType('PASSPORT');
    if (!senderPassport) setSenderPassport(passNo);
    setUploadFeedback({
      message: language === 'my'
        ? `နိုင်ငံကူးလက်မှတ် (Passport) အောင်မြင်စွာ ပူးတွဲပြီးပါပြီ`
        : `Successfully attached Sender Passport`
    });
    setTimeout(() => setUploadFeedback(null), 5000);
  };

  // Helper to generate sample Bank Deposit Slip Voucher
  const handleAttachSampleDepositSlip = () => {
    const branch = db.branches.find(b => b.id === sendingBranchId);
    const branchName = branch ? `${branch.nameEn} (${branch.code})` : 'Yangon Main Branch (BR-001)';
    const amountStr = `${sendAmount.toLocaleString()} ${sourceCurrency}`;
    const url = createSampleDepositReceiptSvg(
      senderName || 'U ZAW WIN HTET',
      senderNrc || '12/BAHANA(N)184920',
      amountStr,
      branchName,
      new Date().toLocaleDateString('en-GB')
    );
    const slipName = `Deposit_Slip_${(senderName || 'Sender').replace(/\s+/g, '_')}_${Date.now().toString().slice(-4)}.svg`;
    const doc = { url, name: slipName, type: 'image/svg+xml', size: '22.5 KB' };
    setDepositReceiptDoc(doc);
    setProofCategory('DEPOSIT_RECEIPT');
    setProofDocumentName(slipName);
    setUploadFeedback({
      message: language === 'my'
        ? `ဘဏ်ငွေသွင်းပြေစာ (Deposit Slip Voucher) နမူနာ အောင်မြင်စွာ ပူးတွဲပြီးပါပြီ`
        : `Successfully generated and attached Bank Cash Deposit Slip Voucher`
    });
    setTimeout(() => setUploadFeedback(null), 5000);
  };

  // Generic File Upload Handler (plain file attachment without OCR)
  const handleUploadFile = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'sender-file' | 'nrc-front' | 'nrc-back' | 'nrc-both' | 'passport' | 'deposit' | 'custom'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    readFileAsOptimizedDataUrl(file).then((opt) => {
      const url = opt.dataUrl;
      const size = opt.sizeStr;
      const doc = { url, name: opt.name, type: opt.type, size };

      if (target === 'sender-file' || target === 'nrc-front') {
        setSenderNrcFrontDoc(doc);
      } else if (target === 'nrc-back') {
        setSenderNrcBackDoc(doc);
      } else if (target === 'passport') {
        setSenderPassportDoc(doc);
      } else if (target === 'deposit') {
        setDepositReceiptDoc(doc);
        setProofCategory('DEPOSIT_RECEIPT');
        setProofDocumentName(file.name);
      } else if (target === 'custom') {
        setCustomProofDoc(doc);
        setProofCategory('CUSTOM');
        setProofDocumentName(file.name);
      }

      setUploadFeedback({
        message: language === 'my'
          ? `${file.name} ဖိုင်အား အောင်မြင်စွာ ပူးတွဲပြီးပါပြီ (${size})`
          : `File "${file.name}" attached successfully (${size})`
      });
      setTimeout(() => setUploadFeedback(null), 5000);
    });
    e.target.value = '';
  };

  // Remove document
  const handleRemoveDoc = (target: 'nrc-front' | 'nrc-back' | 'passport' | 'deposit' | 'custom') => {
    if (target === 'nrc-front') setSenderNrcFrontDoc(null);
    else if (target === 'nrc-back') setSenderNrcBackDoc(null);
    else if (target === 'passport') setSenderPassportDoc(null);
    else if (target === 'deposit') {
      setDepositReceiptDoc(null);
      if (proofCategory === 'DEPOSIT_RECEIPT') setProofDocumentName('');
    } else if (target === 'custom') {
      setCustomProofDoc(null);
      if (proofCategory === 'CUSTOM') setProofDocumentName('');
    }
  };

  // Open Document in Lightbox
  const openLightbox = (params: {
    title: string;
    url?: string;
    name?: string;
    type?: string;
    size?: string;
    idNumber?: string;
    sender?: string;
  }) => {
    if (!params.url) return;
    setLightboxDoc({
      isOpen: true,
      title: params.title,
      url: params.url,
      name: params.name || 'Document_Attachment',
      type: params.type || 'image/svg+xml',
      size: params.size,
      idNumber: params.idNumber || senderNrc || senderPassport,
      sender: params.sender || senderName
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!senderName || !senderPhone) {
      setErrorMessage(language === 'my' ? 'ငွေလွှဲပို့သူ အမည်နှင့် ဖုန်းနံပါတ် ဖြည့်စွက်ပါ' : 'Please fill in Sender Name and Phone');
      return;
    }

    if (!receiverName || !receiverPhone) {
      setErrorMessage(language === 'my' ? 'ငွေလွှဲလက်ခံသူ အမည်နှင့် ဖုန်းနံပါတ် ဖြည့်စွက်ပါ' : 'Please fill in Receiver Name and Phone');
      return;
    }

    if (sendAmount <= 0) {
      setErrorMessage(language === 'my' ? 'လွှဲပို့ငွေပမာဏ သုညထက် ကြီးရပါမည်' : 'Send amount must be greater than zero');
      return;
    }

    // Hard block if Blacklist Critical (Screened strictly by exact NRC)
    const currentSenderMatch = senderIdType === 'NRC' ? checkExactNrcBlacklist(senderNrc, 'CRITICAL') : null;
    const currentReceiverMatch = receiverNrc ? checkExactNrcBlacklist(receiverNrc, 'CRITICAL') : null;

    if (currentSenderMatch && currentSenderMatch.riskLevel === 'CRITICAL') {
      setErrorMessage(
        language === 'my' 
          ? `ငွေလွှဲပို့သူသည် နာမည်ပျက်စာရင်း (${currentSenderMatch.reason}) တွင် ပါဝင်နေသဖြင့် တားမြစ်ထားပါသည်` 
          : `Sender is flagged on CRITICAL Blacklist (${currentSenderMatch.reason}). Submission blocked.`
      );
      return;
    }

    if (currentReceiverMatch && currentReceiverMatch.riskLevel === 'CRITICAL') {
      setErrorMessage(
        language === 'my' 
          ? `ငွေလွှဲလက်ခံသူသည် နာမည်ပျက်စာရင်း (${currentReceiverMatch.reason}) တွင် ပါဝင်နေသဖြင့် တားမြစ်ထားပါသည်` 
          : `Receiver is flagged on CRITICAL Blacklist (${currentReceiverMatch.reason}). Submission blocked.`
      );
      return;
    }

    // MTO & CBM Inward Myanmar Domestic Limits Check
    if (isInternationalToDomestic && activeComplianceLimit?.active !== false) {
      if (isMtoTxExceeded) {
        setErrorMessage(
          language === 'my'
            ? `ငွေလွှဲပို့ငွေပမာဏ (${Number(sendAmount).toLocaleString()} ${sourceCurrency}) သည် သက်ဆိုင်ရာ MTO မိတ်ဖက်၏ တစ်ကြိမ် ကန့်သတ်ချက် (${mtoLimitCap.toLocaleString()} ${sourceCurrency}) ထက် ${mtoExceededBy.toLocaleString()} ${sourceCurrency} ကျော်လွန်နေသဖြင့် ငွေလွှဲခွင့်မပြုပါ`
            : `Send amount (${Number(sendAmount).toLocaleString()} ${sourceCurrency}) exceeds MTO partner limit of ${mtoLimitCap.toLocaleString()} ${sourceCurrency} by ${mtoExceededBy.toLocaleString()} ${sourceCurrency}.`
        );
        return;
      }

      if (isUsdTxExceeded) {
        setErrorMessage(
          language === 'my'
            ? `ဤငွေလွှဲမှု၏ အခြေခံဒေါ်လာတန်ဖိုး ($${effectiveUsdAmount.toFixed(2)} USD) သည် မြန်မာနိုင်ငံတော်ဗဟိုဘဏ် (CBM) ပြည်တွင်း Inward တစ်ကြိမ်လျှင် ဒေါ်လာကန့်သတ်ချက် ($${inwardUsdTxCap.toLocaleString()} USD) ထက် $${usdTxExceededBy.toFixed(2)} USD ကျော်လွန်နေသဖြင့် ငွေလွှဲခွင့်မပြုပါ`
            : `Transaction base USD amount ($${effectiveUsdAmount.toFixed(2)} USD) exceeds Central Bank of Myanmar (CBM) domestic inward limit of $${inwardUsdTxCap.toLocaleString()} USD per transaction.`
        );
        return;
      }

      if (isUsdMonthlyExceeded) {
        setErrorMessage(
          language === 'my'
            ? `ဤလွှဲငွေအပါအဝင် လစဉ် စုစုပေါင်းဒေါ်လာပမာဏ ($${projectedMonthlyUsd.toFixed(2)} USD) သည် မြန်မာနိုင်ငံတော်ဗဟိုဘဏ် (CBM) တစ်လတာ ဒေါ်လာကန့်သတ်ချက် ($${inwardUsdMonthlyCap.toLocaleString()} USD) ထက် $${usdMonthlyExceededBy.toFixed(2)} USD ကျော်လွန်နေသဖြင့် ငွေလွှဲခွင့်မပြုပါ`
            : `Cumulative monthly inward remittance ($${projectedMonthlyUsd.toFixed(2)} USD) exceeds CBM domestic monthly ceiling of $${inwardUsdMonthlyCap.toLocaleString()} USD.`
        );
        return;
      }
    }

    const selectedPurpose = db.purposes.find(p => p.id === purposeId);

    // Resolve Sender Attached File details
    const resolvedProofUrl = senderNrcFrontDoc?.url;
    const resolvedProofName = senderNrcFrontDoc?.name;
    const resolvedProofType = senderNrcFrontDoc?.type;
    const resolvedProofSize = senderNrcFrontDoc?.size;

    setIsSubmitting(true);
    try {
      // Check if sender or receiver is new before submission
      const isSenderNew = !selectedSenderCustomer && !db.customers.some(c => 
        (c.nrcNumber && senderNrc && c.nrcNumber.trim().toLowerCase() === senderNrc.trim().toLowerCase()) ||
        ((c.passportNumber || c.passbookNumber) && senderPassport && (c.passportNumber || c.passbookNumber)?.trim().toLowerCase() === senderPassport.trim().toLowerCase()) ||
        (c.fullNameEn.trim().toLowerCase() === senderName.trim().toLowerCase() && (!senderPhone || !c.phone || c.phone.trim() === senderPhone.trim()))
      );
      const isReceiverNew = !selectedReceiverCustomer && !db.customers.some(c => 
        (c.nrcNumber && receiverNrc && c.nrcNumber.trim().toLowerCase() === receiverNrc.trim().toLowerCase()) ||
        ((c.passportNumber || c.passbookNumber) && receiverPassport && (c.passportNumber || c.passbookNumber)?.trim().toLowerCase() === receiverPassport.trim().toLowerCase()) ||
        (c.fullNameEn.trim().toLowerCase() === receiverName.trim().toLowerCase() && (!receiverPhone || !c.phone || c.phone.trim() === receiverPhone.trim()))
      );

      const newTx = await createOutwardRemittance({
        createdDate: entryDateTime ? new Date(entryDateTime).toISOString() : new Date().toISOString(),
        scope,
        senderCustomerId: selectedSenderCustomer?.id,
        senderName,
        senderNameMm,
        senderIdType,
        senderNrc,
        senderPassport: senderPassport || undefined,
        senderPassbook: senderPassport || undefined,
        senderPhone,
        senderAddress,
        senderCountryCode,
        senderFatherName,
        senderOccupation,
        senderSourceOfFund,
        senderDateOfBirth: formatToDDMMYYYY(senderDateOfBirth) || senderDateOfBirth,
        
        // Sender Attached File
        senderNrcAttachment: senderNrcFrontDoc?.url,
        senderNrcAttachmentName: senderNrcFrontDoc?.name,
        senderNrcAttachmentType: senderNrcFrontDoc?.type,
        senderNrcAttachmentSize: senderNrcFrontDoc?.size,
        senderNrcFrontAttachment: senderNrcFrontDoc?.url,
        senderNrcFrontAttachmentName: senderNrcFrontDoc?.name,
        senderNrcFrontAttachmentType: senderNrcFrontDoc?.type,
        senderNrcFrontAttachmentSize: senderNrcFrontDoc?.size,

        receiverCustomerId: selectedReceiverCustomer?.id,
        receiverName,
        receiverNameMm,
        receiverOccupation,
        receiverNrc,
        receiverPassport: receiverPassport || undefined,
        receiverPassbook: receiverPassport || undefined,
        receiverDateOfBirth: formatToDDMMYYYY(receiverDateOfBirth) || receiverDateOfBirth,
        receiverFatherName,
        receiverPhone,
        receiverAddress,
        receiverCountryCode,
        sourceCurrency,
        targetCurrency,
        sendAmount: Number(sendAmount),
        exchangeRate: Number(exchangeRate),
        receiveAmount: Number(calculatedReceiveAmount),
        serviceFee: Number(serviceFee),
        commissionFee: Number(commissionFee),
        totalPayableAmount: Number(totalPayableAmount),

        // USD Base & Allowance payload
        isUsdBase,
        usdAmount: isUsdBase ? calculatedUsdAmount : undefined,
        usdExchangeRate: isUsdBase ? Number(usdExchangeRate) : undefined,
        usdServiceFee: isUsdBase ? calculatedUsdServiceFee : undefined,
        baseReceiveAmount: isUsdBase && calculatedUsdAllowanceAmount > 0 ? Number(baseReceiveAmount) : undefined,
        usdAllowanceRate: isUsdBase && targetCurrency === 'MMK' && Number(usdAllowancePerUsd) > 0 ? Number(usdAllowancePerUsd) : undefined,
        usdAllowanceAmount: isUsdBase && targetCurrency === 'MMK' && calculatedUsdAllowanceAmount > 0 ? calculatedUsdAllowanceAmount : undefined,

        payoutMethod,
        payoutBankName,
        payoutAccountNumber,
        sendingBranchId,
        payoutBranchId: payoutBranchId || undefined,
        senderBranchName: db.branches.find(b => b.id === sendingBranchId)?.nameEn,
        receiverBranchName: db.branches.find(b => b.id === payoutBranchId)?.nameEn,
        partnerCompanyId,
        purposeId,
        purposeName: selectedPurpose ? (language === 'my' ? selectedPurpose.nameMm : selectedPurpose.nameEn) : 'General',
        senderNote,
        proofDocumentName: resolvedProofName,
        proofDocumentUrl: resolvedProofUrl,
        proofDocumentType: resolvedProofType,
        proofDocumentSize: resolvedProofSize,
        status: 'PENDING_APPROVAL',
      });

      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.6 }
      });

      setCreatedTx(newTx);

      // Feedback notification for newly auto-added customers
      const newCustTags: string[] = [];
      if (isSenderNew && senderName.trim()) {
        newCustTags.push(language === 'my' ? `ငွေလွှဲသူ (${senderName.trim()})` : `Sender: ${senderName.trim()}`);
      }
      if (isReceiverNew && receiverName.trim()) {
        newCustTags.push(language === 'my' ? `ငွေလက်ခံသူ (${receiverName.trim()})` : `Receiver: ${receiverName.trim()}`);
      }

      if (newCustTags.length > 0) {
        setUploadFeedback({
          message: language === 'my'
            ? `✨ အသစ်ဖြစ်သော ဖောက်သည် ${newCustTags.join(' နှင့် ')} အား Customer Profiles ဇယားသို့ အလိုအလျောက် ထည့်သွင်းပြီးပါပြီ (Auto-added to customer table)`
            : `✨ Auto-added new customer profile(s) [${newCustTags.join(' & ')}] to Customer Profiles table.`
        });
        setTimeout(() => setUploadFeedback(null), 8000);
      }

      // Reset form amounts
      setSendAmount(0);
      setSenderNote('');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to submit remittance transaction');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Title & Scope selector */}
      {/* Sleek Compact Header Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center space-x-2.5">
              <span className="w-8 h-8 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
                <Send className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-lg font-bold text-white tracking-tight leading-tight">
                  {t.outwardEntryTitle}
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {t.outwardEntrySubtitle}
                </p>
              </div>
            </div>
          </div>

          {/* Controls: Date/Time + Scope Switch + Sending Branch */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Live Clock & Timestamp Picker */}
            <div className="flex items-center space-x-1.5 bg-slate-950/80 border border-slate-700/80 px-2.5 py-1.5 rounded-xl text-xs font-mono shadow-inner">
              <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <input
                type="datetime-local"
                value={entryDateTime}
                onChange={(e) => setEntryDateTime(e.target.value)}
                className="bg-transparent text-xs font-mono text-white focus:outline-none cursor-pointer"
                title={language === 'my' ? 'ငွေလွှဲချိန် သတ်မှတ်ရန်' : 'Transaction Date & Time'}
              />
              <button
                type="button"
                onClick={handleResetToCurrentTime}
                className="text-[10px] text-sky-400 hover:text-sky-300 ml-1 p-0.5"
                title={language === 'my' ? 'ယခုအချိန် ပြန်သတ်မှတ်မည်' : 'Reset to current system time'}
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            </div>

            {/* Scope Switch */}
            <div className="flex items-center bg-slate-950/80 p-1 rounded-xl border border-slate-700/80">
              <button
                type="button"
                onClick={() => handleScopeChange('INTERNATIONAL')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  scope === 'INTERNATIONAL'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t.international}
              </button>
              <button
                type="button"
                onClick={() => handleScopeChange('DOMESTIC')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  scope === 'DOMESTIC'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t.domestic}
              </button>
            </div>

            {/* Sending Branch badge */}
            <div className="flex items-center space-x-1.5 text-xs text-slate-300 bg-slate-800/90 px-2.5 py-1.5 rounded-xl border border-slate-700">
              <Building2 className="w-3.5 h-3.5 text-sky-400" />
              <span className="font-semibold text-white truncate max-w-[130px] sm:max-w-none">
                {db.branches.find(b => b.id === sendingBranchId)?.nameEn || 'Yangon HQ'}
              </span>
            </div>

            {/* Default Status Badge */}
            <div 
              className={`hidden sm:flex px-2 py-1 rounded-lg text-[10px] font-bold border items-center gap-1.5 ${
                isMyanmarLogin 
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
              <span>{isMyanmarLogin ? 'Domestic / NRC' : 'Intl / Passport'}</span>
            </div>
            <button
              type="button"
              onClick={handleApplyCountryDefaultStatus}
              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-[10px] font-semibold border border-slate-700 transition-colors cursor-pointer"
              title={language === 'my' ? 'မူရင်းသတ်မှတ်ချက်သို့ ပြန်ထားမည်' : 'Reset to country default status'}
            >
              ↺
            </button>
          </div>
        </div>
      </div>

      {/* Error / Warning Alert Banner */}
      {errorMessage && (
        <div className="bg-rose-950/80 border border-rose-500 text-rose-200 rounded-xl p-4 flex items-start space-x-3 text-xs">
          <AlertCircle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
          <div>
            <strong className="font-bold text-rose-300 block">{t.warning}:</strong>
            <span>{errorMessage}</span>
          </div>
        </div>
      )}

      {/* Upload & Replace Feedback Banner */}
      {uploadFeedback && (
        <div className="flex items-center justify-between p-3.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 text-xs shadow-lg animate-in fade-in duration-200">
          <div className="flex items-center space-x-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-semibold">{uploadFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setUploadFeedback(null)}
            className="text-emerald-400 hover:text-white p-1 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Blacklist Critical Warnings if triggered */}
      {(senderMatch || receiverMatch) && (
        <div className="bg-rose-950/90 border-2 border-rose-500 text-white rounded-2xl p-5 shadow-2xl space-y-3 animate-pulse">
          <div className="flex items-center space-x-3">
            <ShieldAlert className="w-6 h-6 text-rose-400 flex-shrink-0" />
            <h3 className="text-sm font-black uppercase tracking-wider text-rose-300">
              {t.blacklistWarningTitle}
            </h3>
          </div>
          
          {senderMatch && (
            <div className="bg-rose-900/40 p-3 rounded-xl border border-rose-700 text-xs space-y-1">
              <strong className="text-rose-200 font-bold block">
                🚨 Sender Match: {senderMatch.fullNameEn} ({senderMatch.fullNameMm})
              </strong>
              <div className="text-slate-300">
                <span>NRC: </span><span className="font-mono text-white">{senderMatch.nrcNumber}</span> | 
                <span> Passport: </span><span className="font-mono text-white">{senderMatch.passportNumber || senderMatch.passbookNumber || '-'}</span> | 
                <span> Risk: </span><span className="font-bold text-rose-400">{senderMatch.riskLevel}</span>
              </div>
              <div className="text-rose-200 italic mt-1 bg-black/30 p-2 rounded">
                Note: "{senderMatch.note}"
              </div>
            </div>
          )}

          {receiverMatch && (
            <div className="bg-rose-900/40 p-3 rounded-xl border border-rose-700 text-xs space-y-1">
              <strong className="text-rose-200 font-bold block">
                🚨 Receiver Match: {receiverMatch.fullNameEn} ({receiverMatch.fullNameMm})
              </strong>
              <div className="text-slate-300">
                <span>NRC: </span><span className="font-mono text-white">{receiverMatch.nrcNumber}</span> | 
                <span> Passport: </span><span className="font-mono text-white">{receiverMatch.passportNumber || receiverMatch.passbookNumber || '-'}</span>
              </div>
              <div className="text-rose-200 italic mt-1 bg-black/30 p-2 rounded">
                Note: "{receiverMatch.note}"
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Entry Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Balanced 2-Column Grid Layout: Left (Sender & Financials), Right (Receiver & Routing) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* LEFT COLUMN: Sender Information & Financials */}
          <div className="space-y-5">
            {/* UPPER FRAME: Sender Information */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
              <div className="flex items-center space-x-2">
                <User className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                  {t.senderInformation}
                </h3>
              </div>
              <div className="flex items-center space-x-2">
                {/* Quick Customer Picker */}
                <select
                  onChange={(e) => handleSelectSenderCustomer(e.target.value)}
                  className="bg-slate-800 text-slate-300 text-xs rounded-lg px-2.5 py-1.5 border border-slate-700 focus:outline-none cursor-pointer"
                  defaultValue=""
                >
                  <option value="" disabled>{language === 'my' ? '-- ဖောက်သည် အမြန်ရွေးရန် --' : '-- Customer Picker --'}</option>
                  {db.customers.map(c => (
                    <option key={c.id} value={c.id}>{c.fullNameEn} ({c.nrcNumber || c.passportNumber || c.phone})</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Customer Profile Auto Search (customer_profiles table) */}
            <div className="bg-slate-950/80 p-3.5 rounded-xl border border-emerald-500/30 space-y-2 shadow-inner">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center space-x-2">
                  <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                    <Search className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{language === 'my' ? 'ငွေလွှဲသူ Customer အချက်အလက် အလိုအလျောက် ရှာဖွေဖြည့်သွင်းခြင်း' : 'Auto Search & Auto-Fill Sender from customer_profiles'}</span>
                  </span>
                  <span className="text-[10px] bg-emerald-500/15 text-emerald-300 font-mono font-bold px-2 py-0.5 rounded border border-emerald-500/30">
                    customer_profiles ({db.customers.length})
                  </span>
                </div>
                <span className="text-[10px] text-slate-400">
                  {language === 'my' ? '🔍 Contain ရှာဖွေမှု (အမည်၊ ဖုန်း၊ NRC၊ Passport)' : '🔍 Search by Contain (Name, Phone, NRC, Passport)'}
                </span>
              </div>

              <CustomerSearchAutoFill
                label={language === 'my' ? 'ငွေလွှဲသူ Customer ရှာရန်' : 'Sender Customer Profile'}
                placeholder={language === 'my' ? '🔍 အမည်၊ ဖုန်း၊ NRC သို့မဟုတ် Passport နံပါတ် ရိုက်ထည့်ရှာပါ (Auto Search & Fill)...' : '🔍 Search Sender by Name, Phone, NRC, Passport...'}
                onSelectCustomer={handleSelectSenderCustomer}
                selectedCustomer={selectedSenderCustomer}
                onClearCustomer={handleClearSenderCustomer}
                language={language}
                themeColor="emerald"
                localCustomers={db.customers}
                roleTag="SENDER"
              />
            </div>

            {/* Sender Information Fields in Requested Order */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {/* 1. Original Country */}
              <div>
                <label className="block text-slate-400 mb-1 font-medium">
                  {language === 'my' ? 'မူရင်းနိုင်ငံ (Original Country)' : 'Original Country'}
                </label>
                <select
                  value={senderCountryCode}
                  onChange={(e) => setSenderCountryCode(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-sky-500 focus:outline-none"
                >
                  {db.countries.map(c => (
                    <option key={c.id} value={c.code}>{c.flagEmoji} {language === 'my' ? c.nameMm : c.nameEn}</option>
                  ))}
                </select>
              </div>

              {/* 2. Name */}
              <div className="relative">
                <label className="block text-slate-400 mb-1 font-medium">
                  {language === 'my' ? 'အမည် (Name)' : 'Name'} *
                </label>
                <input
                  type="text"
                  required
                  value={senderName}
                  onChange={(e) => {
                    setSenderName(e.target.value);
                    if (selectedSenderCustomer && e.target.value !== selectedSenderCustomer.fullNameEn) {
                      setSelectedSenderCustomer(null);
                    }
                  }}
                  placeholder="e.g. U Zaw Win Htet"
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />

                {/* Inline suggestions popup when typing in Sender Name */}
                {senderNameSuggestions.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-2 bg-slate-900/98 backdrop-blur-md border-2 border-emerald-500/80 rounded-2xl shadow-2xl p-2 space-y-1 divide-y divide-slate-800">
                    <div className="text-xs text-white font-bold px-2 py-1 flex items-center justify-between border-b border-slate-700/80 pb-1.5">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{language === 'my' ? 'customer_profiles တွင် ကိုက်ညီသူများ (Auto-Fill):' : 'Matching customer_profiles (Click to Auto-Fill):'}</span>
                      </span>
                      <span className="text-[11px] text-emerald-300 bg-emerald-500/20 border border-emerald-500/40 px-2 py-0.5 rounded-full font-mono font-bold">{senderNameSuggestions.length} found</span>
                    </div>
                    <div className="space-y-1 pt-1">
                      {senderNameSuggestions.map((cust) => (
                        <button
                          key={cust.id}
                          type="button"
                          onClick={() => handleSelectSenderCustomer(cust)}
                          className="w-full text-left px-3 py-2 rounded-xl hover:bg-gradient-to-r hover:from-emerald-600 hover:via-emerald-600 hover:to-teal-600 hover:text-white text-xs flex items-center justify-between group transition-all cursor-pointer hover:shadow-lg hover:ring-2 hover:ring-emerald-300/80 hover:scale-[1.005]"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-white group-hover:text-white group-hover:drop-shadow-xs text-sm truncate">{cust.fullNameEn}</span>
                              {cust.fullNameMm && <span className="text-slate-400 group-hover:text-emerald-100 text-xs font-semibold truncate">({cust.fullNameMm})</span>}
                              <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-slate-800 group-hover:bg-white/20 text-slate-300 group-hover:text-white border border-slate-700 group-hover:border-white/40">
                                {cust.customerCode || 'CUST'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 group-hover:text-emerald-50 flex flex-wrap items-center gap-2.5 mt-1">
                              {cust.phone && <span className="font-medium group-hover:text-white font-mono">📞 {cust.phone}</span>}
                              {cust.nrcNumber && <span className="text-amber-400 group-hover:text-slate-950 group-hover:bg-amber-400 group-hover:px-1.5 group-hover:py-0.5 group-hover:rounded font-bold font-mono">🆔 {cust.nrcNumber}</span>}
                              {cust.passportNumber && <span className="text-sky-400 group-hover:text-slate-950 group-hover:bg-cyan-100 group-hover:px-1.5 group-hover:py-0.5 group-hover:rounded font-bold font-mono">🛂 {cust.passportNumber}</span>}
                            </div>
                          </div>
                          <span className="shrink-0 text-xs bg-emerald-600 group-hover:bg-white text-white group-hover:text-emerald-900 font-extrabold px-3 py-1.5 rounded-lg shadow-md group-hover:ring-1 group-hover:ring-emerald-200 flex items-center gap-1.5 transition-all">
                            <Check className="w-3.5 h-3.5" />
                            <span>{language === 'my' ? 'တန်းဖြည့်မည်' : 'Fill'}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Occupation */}
              <div>
                <label className="block text-slate-400 mb-1 font-medium">
                  {language === 'my' ? 'အလုပ်အကိုင် (Occupation)' : 'Occupation'}
                </label>
                <input
                  type="text"
                  value={senderOccupation}
                  onChange={(e) => setSenderOccupation(e.target.value)}
                  placeholder={language === 'my' ? 'အလုပ်အကိုင်' : 'e.g. Company Staff / Business'}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              {/* 4. NRC / Passport */}
              <div>
                <div className="flex items-center justify-between mb-1 gap-1.5">
                  <label className="text-slate-400 font-medium flex items-center gap-1">
                    <span>{language === 'my' ? 'မှတ်ပုံတင် / နိုင်ငံကူးလက်မှတ် (NRC / Passport)' : 'NRC / Passport'} *</span>
                    {senderIdType === 'NRC' && (
                      senderMatch ? <span className="text-rose-400 font-bold">(FLAGGED)</span> : (senderNrc ? <span className="text-emerald-400">✓</span> : null)
                    )}
                  </label>
                  <div className="inline-flex bg-slate-900 p-0.5 rounded-md border border-slate-700 text-[10px] shrink-0">
                    <button
                      type="button"
                      id="sender-id-type-nrc-btn"
                      onClick={() => setSenderIdType('NRC')}
                      className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                        senderIdType === 'NRC'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      NRC
                    </button>
                    <button
                      type="button"
                      id="sender-id-type-passport-btn"
                      onClick={() => setSenderIdType('PASSPORT')}
                      className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                        senderIdType === 'PASSPORT'
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Passport
                    </button>
                  </div>
                </div>
                {senderIdType === 'NRC' ? (
                  <input
                    type="text"
                    required
                    value={senderNrc}
                    onChange={(e) => setSenderNrc(e.target.value)}
                    placeholder="12/BAHANA(N)184920"
                    className={`w-full bg-slate-800 border rounded-xl px-3 py-2 text-white font-mono placeholder-slate-500 focus:outline-none ${
                      senderMatch ? 'border-rose-500 bg-rose-950/30' : 'border-slate-700 focus:border-emerald-500'
                    }`}
                  />
                ) : (
                  <input
                    type="text"
                    required
                    value={senderPassport}
                    onChange={(e) => setSenderPassport(e.target.value)}
                    placeholder="MA-918234"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                )}
              </div>

              {/* 5. Date of Birth (DD/MM/YYYY) */}
              <div>
                <DobDatePicker
                  id="sender-dob-entry"
                  label={language === 'my' ? 'မွေးသက္ကရာဇ် (Date of Birth - DD/MM/YYYY)' : 'Date of Birth (DD/MM/YYYY)'}
                  placeholder="DD/MM/YYYY"
                  value={senderDateOfBirth}
                  onChange={(formattedDob) => setSenderDateOfBirth(formattedDob)}
                  language={language}
                />
              </div>

              {/* 6. Father Name */}
              <div>
                <label className="block text-slate-400 mb-1 font-medium">
                  {language === 'my' ? 'အဘအမည် (Father Name)' : 'Father Name'}
                </label>
                <input
                  type="text"
                  value={senderFatherName}
                  onChange={(e) => setSenderFatherName(e.target.value)}
                  placeholder={language === 'my' ? 'အဘအမည်' : 'e.g. U Tin Aung'}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              {/* 7. Phone No */}
              <div>
                <label className="block text-slate-400 mb-1 font-medium">
                  {language === 'my' ? 'ဖုန်းနံပါတ် (Phone No)' : 'Phone No'} *
                </label>
                <input
                  type="text"
                  required
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder="09-420019283"
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              {/* 8. Address */}
              <div>
                <label className="block text-slate-400 mb-1 font-medium">
                  {language === 'my' ? 'နေရပ်လိပ်စာ (Address)' : 'Address'}
                </label>
                <input
                  type="text"
                  value={senderAddress}
                  onChange={(e) => setSenderAddress(e.target.value)}
                  placeholder={language === 'my' ? 'နေရပ်လိပ်စာ' : 'e.g. No. 12, Bahan Rd, Yangon'}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none font-medium"
                />
              </div>

              {/* 9. Attached File */}
              <div className="sm:col-span-2">
                <label className="block text-slate-400 mb-1 font-medium">
                  {language === 'my' ? 'ပူးတွဲဖိုင် (Attached File)' : 'Attached File'}
                </label>
                {senderNrcFrontDoc ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-800/80 border border-emerald-500/40">
                    <div className="flex items-center space-x-2 min-w-0">
                      <Paperclip className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="font-mono text-xs text-white truncate max-w-[220px] sm:max-w-[300px]" title={senderNrcFrontDoc.name}>
                        {senderNrcFrontDoc.name}
                      </span>
                      {senderNrcFrontDoc.size && (
                        <span className="text-[11px] text-emerald-400 font-semibold shrink-0">({senderNrcFrontDoc.size})</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openLightbox({
                          title: senderNrcFrontDoc.name || 'Attached File',
                          url: senderNrcFrontDoc.url,
                          name: senderNrcFrontDoc.name,
                          type: senderNrcFrontDoc.type,
                          size: senderNrcFrontDoc.size,
                          idNumber: senderIdType === 'NRC' ? senderNrc : senderPassport
                        })}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>{language === 'my' ? 'ကြည့်ရန်' : 'Preview'}</span>
                      </button>
                      <label className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-[11px] font-semibold transition-colors cursor-pointer">
                        <Upload className="w-3 h-3" />
                        <span>{language === 'my' ? 'ပြောင်းမည်' : 'Replace'}</span>
                        <input
                          type="file"
                          accept="image/*,.pdf,.svg,.doc,.docx"
                          className="hidden"
                          onChange={(e) => handleUploadFile(e, 'sender-file')}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => handleRemoveDoc('nrc-front')}
                        className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950 text-slate-400 hover:text-rose-400 border border-slate-700 transition-colors cursor-pointer"
                        title={language === 'my' ? 'ပယ်ဖျက်မည်' : 'Remove'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-xl bg-slate-800 border border-dashed border-slate-600 hover:border-emerald-500/60 text-slate-300 cursor-pointer transition-colors">
                    <span className="flex items-center space-x-2 text-slate-400">
                      <Paperclip className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{language === 'my' ? 'ဖိုင်ရွေးချယ်ပူးတွဲပါ (JPG, PNG, PDF, DOC)...' : 'Choose a file to attach (JPG, PNG, PDF, DOC)...'}</span>
                    </span>
                    <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold shrink-0">
                      <Upload className="w-3 h-3" />
                      <span>{language === 'my' ? 'ဖိုင်ရွေးမည်' : 'Attach File'}</span>
                    </span>
                    <input
                      type="file"
                      accept="image/*,.pdf,.svg,.doc,.docx"
                      className="hidden"
                      onChange={(e) => handleUploadFile(e, 'sender-file')}
                    />
                  </label>
                )}
              </div>
            </div>
          </div>

            {/* Section 3: Financials, Exchange Rate & Settlement */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center space-x-2">
                  <Calculator className="w-5 h-5 text-amber-400" />
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                    {t.financialDetails}
                  </h3>
                </div>
                <span className="text-xs text-slate-400 font-mono">
                  Rate ID: LIVE-{sourceCurrency}/{targetCurrency}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                {/* Source Currency */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">{t.sourceCurrency}</label>
                  <select
                    value={sourceCurrency}
                    onChange={(e) => setSourceCurrency(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:border-sky-500 focus:outline-none"
                  >
                    {db.currencies.map(c => (
                      <option key={c.id} value={c.code}>{c.code} - {language === 'my' ? c.nameMm : c.nameEn}</option>
                    ))}
                  </select>
                </div>

                {/* Target Currency */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">{t.targetCurrency}</label>
                  <select
                    value={targetCurrency}
                    onChange={(e) => setTargetCurrency(e.target.value)}
                    disabled={scope === 'DOMESTIC'}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white font-bold focus:border-sky-500 focus:outline-none disabled:opacity-60"
                  >
                    {db.currencies.map(c => (
                      <option key={c.id} value={c.code}>{c.code} - {language === 'my' ? c.nameMm : c.nameEn}</option>
                    ))}
                  </select>
                </div>

                {/* Send Amount */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">{t.sendAmount} *</label>
                  <div className="relative">
                    <input
                      type="number"
                      required
                      min="0"
                      step="any"
                      value={sendAmount}
                      onChange={(e) => setSendAmount(Number(e.target.value))}
                      onFocus={(e) => e.target.select()}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white font-mono font-bold text-sm focus:border-sky-500 focus:outline-none"
                    />
                    <span className="absolute right-3 top-2.5 text-slate-400 font-bold">{sourceCurrency}</span>
                  </div>
                </div>

                {/* Exchange Rate */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-400 font-medium">{t.exchangeRate}</label>
                    {sourceCurrency !== targetCurrency && (
                      <span className="text-[10px] text-emerald-400 font-mono font-bold">
                        1 {sourceCurrency === 'MMK' ? targetCurrency : sourceCurrency} = {exchangeRate.toLocaleString()} MMK
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type="number"
                      step="any"
                      value={exchangeRate}
                      onChange={(e) => setExchangeRate(Number(e.target.value))}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-emerald-400 font-mono font-bold text-sm focus:border-sky-500 focus:outline-none"
                    />
                    <span className="absolute right-3 top-2.5 text-slate-400 font-bold">
                      {sourceCurrency === targetCurrency ? targetCurrency : 'MMK'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Fee Settings Row: Service Fee & Commission Fee */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs pt-1 border-t border-slate-800/80">
                {/* Service Fee */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">
                    {language === 'my' ? 'ဝန်ဆောင်ခ (Service Fee)' : 'Service Fee'}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={serviceFee}
                      onChange={(e) => setServiceFee(Number(e.target.value) || 0)}
                      onFocus={(e) => e.target.select()}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white font-mono font-bold text-sm focus:border-sky-500 focus:outline-none"
                    />
                    <span className="absolute right-3 top-2.5 text-slate-400 font-bold">{sourceCurrency}</span>
                  </div>
                </div>

                {/* Commission Fee */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">
                    {language === 'my' ? 'ကော်မရှင်ကြေး (Commission Fee)' : 'Commission Fee'}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={commissionFee}
                      onChange={(e) => setCommissionFee(Number(e.target.value) || 0)}
                      onFocus={(e) => e.target.select()}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white font-mono font-bold text-sm focus:border-sky-500 focus:outline-none"
                    />
                    <span className="absolute right-3 top-2.5 text-slate-400 font-bold">{sourceCurrency}</span>
                  </div>
                </div>

                {/* Quick Presets / Information */}
                <div className="sm:col-span-2 flex flex-wrap items-center gap-2 pt-5">
                  <span className="text-[11px] text-slate-400">{language === 'my' ? 'အမြန်ပြင်ဆင်ရန်:' : 'Presets:'}</span>
                  <button
                    type="button"
                    onClick={() => { setServiceFee(0); setCommissionFee(0); }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    0 {sourceCurrency} ({language === 'my' ? 'အခမဲ့' : 'Free'})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const fees = getDefaultFees(sourceCurrency);
                      setServiceFee(fees.service);
                      setCommissionFee(fees.commission);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    {sourceCurrency === 'MMK' ? '15,000 / 5,000 MMK' : sourceCurrency === 'THB' ? '100 / 50 THB' : `${getDefaultFees(sourceCurrency).service} / ${getDefaultFees(sourceCurrency).commission} ${sourceCurrency}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const fees = getDefaultFees(sourceCurrency);
                      setServiceFee(fees.service + fees.commission);
                      setCommissionFee(0);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    {sourceCurrency === 'MMK' ? '10,000 MMK' : sourceCurrency === 'THB' ? '150 THB' : `${getDefaultFees(sourceCurrency).service + getDefaultFees(sourceCurrency).commission} ${sourceCurrency}`}
                  </button>
                </div>
              </div>

              {/* Real-time calculated Result Box */}
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="border-r border-slate-800 pr-4">
                  <span className="text-slate-400 text-xs block">{t.receiveAmount} (လက်ခံရရှိငွေ)</span>
                  <span className="text-2xl font-black text-emerald-400 font-mono mt-1 block">
                    {calculatedReceiveAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })} {targetCurrency}
                  </span>
                  {isUsdBase && targetCurrency === 'MMK' && calculatedUsdAllowanceAmount > 0 && (
                    <div className="mt-1.5 pt-1.5 border-t border-slate-800/80 space-y-0.5 text-[11px] font-mono">
                      <div className="flex items-center justify-between text-slate-400">
                        <span>{language === 'my' ? 'မူရင်းလက်ခံငွေ' : 'Base Receive'}:</span>
                        <span>{baseReceiveAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })} MMK</span>
                      </div>
                      <div className="flex items-center justify-between text-amber-400 font-bold">
                        <span>+ Allowance ({usdAllowancePerUsd} MMK/USD):</span>
                        <span>+{calculatedUsdAllowanceAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })} MMK</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-r border-slate-800 pr-4">
                  <div className="flex justify-between items-center text-xs text-slate-400">
                    <span>{t.serviceFee}:</span>
                    <span className="font-mono text-white font-semibold">{serviceFee.toLocaleString()} {sourceCurrency}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs text-slate-400 mt-1">
                    <span>{t.commissionFee}:</span>
                    <span className="font-mono text-white font-semibold">{commissionFee.toLocaleString()} {sourceCurrency}</span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-slate-500 mt-1.5 pt-1.5 border-t border-slate-800">
                    <span>{language === 'my' ? 'အခကြေးငွေ စုစုပေါင်း' : 'Total Fees'}:</span>
                    <span className="font-mono text-sky-400 font-bold">{(serviceFee + commissionFee).toLocaleString()} {sourceCurrency}</span>
                  </div>
                </div>

                <div>
                  <span className="text-slate-400 text-xs block">{t.totalPayable} (စုစုပေါင်းပေးချေငွေ)</span>
                  <span className="text-xl font-black text-white font-mono mt-1 block">
                    {totalPayableAmount.toLocaleString()} {sourceCurrency}
                  </span>
                </div>
              </div>

              {/* USD Base Checkbox & Conversion Row */}
              <div className="pt-2 border-t border-slate-800/80">
                <div className={`p-3.5 rounded-xl border transition-all ${
                  isUsdBase 
                    ? 'bg-sky-950/40 border-sky-600/70 shadow-md shadow-sky-950/30' 
                    : 'bg-slate-950/40 border-slate-800 hover:border-slate-700'
                }`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <label className="flex items-start sm:items-center space-x-3 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isUsdBase}
                        onChange={(e) => setIsUsdBase(e.target.checked)}
                        className="w-4 h-4 rounded text-sky-600 bg-slate-800 border-slate-600 focus:ring-sky-500 mt-0.5 sm:mt-0 cursor-pointer"
                      />
                      <div>
                        <div className="flex items-center space-x-2">
                          <span className="font-bold text-white text-xs sm:text-sm">
                            {language === 'my' ? '"USD Base" တွက်ချက်မှု ထည့်သွင်းမည် (USD Base)' : '"USD Base" Conversion'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                            isUsdBase ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                          }`}>
                            USD Base
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-400 block mt-0.5">
                          {language === 'my' 
                            ? `သက်ဆိုင်ရာနိုင်ငံ၏ Outward Currency (${targetCurrency}) ကို USD ဒေါ်လာတန်ဖိုးသို့ ပြောင်းလဲတွက်ချက်ပြီး Report နှင့် Voucher များတွင် ဖော်ပြပေးပါမည်` 
                            : `Convert destination outward currency (${targetCurrency}) into USD equivalent for report columns and vouchers`}
                        </span>
                      </div>
                    </label>

                    {isUsdBase && (
                      <div className="flex flex-col gap-2.5 bg-slate-900/90 border border-sky-700/60 p-3 rounded-xl text-xs w-full sm:w-auto">
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="flex items-center space-x-2">
                            <span className="text-slate-400 text-[11px]">
                              {targetCurrency === 'USD' ? 'Rate:' : `1 USD =`}
                            </span>
                            <input
                              type="number"
                              step="any"
                              value={usdExchangeRate}
                              onChange={(e) => setUsdExchangeRate(Number(e.target.value))}
                              className="w-24 bg-slate-950 border border-sky-500/80 rounded-lg px-2.5 py-1 text-sky-300 font-mono font-bold text-xs focus:outline-none focus:ring-1 focus:ring-sky-400 text-center"
                              title={`Exchange rate in ${targetCurrency} per 1 USD`}
                            />
                            <span className="text-slate-300 font-mono font-bold text-xs">{targetCurrency}</span>
                            <button
                              type="button"
                              onClick={() => setUsdExchangeRate(getUsdRateForCurrency(targetCurrency))}
                              className="text-[10px] text-sky-400 hover:text-sky-200 px-1.5 py-0.5 bg-sky-950 rounded border border-sky-800 cursor-pointer"
                              title="Reset to default market rate"
                            >
                              ↺ Auto
                            </button>
                          </div>

                          <div className="h-6 w-px bg-slate-700 hidden sm:block" />

                          <div className="text-right">
                            <span className="text-[10px] text-sky-400 block font-semibold">USD Equivalent (ဒေါ်လာတန်ဖိုး)</span>
                            <span className="text-sm sm:text-base font-black text-emerald-400 font-mono">
                              $ {calculatedUsdAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                            </span>
                          </div>
                        </div>

                        {/* USD Allowance (30 MMK per 1 USD -> Added to Receive Amount) */}
                        {targetCurrency === 'MMK' && (
                          <div className="pt-2 border-t border-sky-800/60 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center space-x-2">
                              <span className="text-amber-300 text-[11px] font-semibold">
                                {language === 'my' ? 'Allowance (1 USD =)' : 'Allowance / 1 USD:'}
                              </span>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                value={usdAllowancePerUsd}
                                onChange={(e) => setUsdAllowancePerUsd(Math.max(0, Number(e.target.value)))}
                                className="w-20 bg-slate-950 border border-amber-500/80 rounded-lg px-2 py-1 text-amber-300 font-mono font-bold text-xs focus:outline-none focus:ring-1 focus:ring-amber-400 text-center"
                                title="Allowance amount in MMK per 1 USD (configured in Admin Setup → 14. Allowance)"
                              />
                              <span className="text-slate-300 font-mono font-bold text-xs">MMK</span>
                              <button
                                type="button"
                                onClick={() => setUsdAllowancePerUsd(configuredUsdAllowancePerUsd)}
                                className="text-[10px] text-amber-300 hover:text-amber-100 px-1.5 py-0.5 bg-amber-950/70 rounded border border-amber-700/70 cursor-pointer"
                                title={`Reset to Admin Setup Allowance (${configuredUsdAllowancePerUsd} MMK / 1 USD)`}
                              >
                                ↺ {configuredUsdAllowancePerUsd}
                              </button>
                            </div>

                            <div className="text-right">
                              <span className="text-[10px] text-amber-300 block font-semibold">
                                {language === 'my' ? 'Allowance ငွေပမာဏ (လက်ခံငွေထဲ ပေါင်းထည့်မည်)' : 'Allowance Amount (Added to Receive)'}
                              </span>
                              <span className="text-sm sm:text-base font-black text-amber-400 font-mono">
                                + {calculatedUsdAllowanceAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MMK
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Regulatory & Compliance Limits Verification (MTO & Inward Domestic CBM USD) */}
            {isInternationalToDomestic && activeComplianceLimit && (
              <div className={`rounded-2xl p-5 border transition-all shadow-sm space-y-4 ${
                isAnyComplianceLimitExceeded 
                  ? 'bg-rose-950/30 border-rose-600/70 shadow-rose-950/20' 
                  : 'bg-slate-900 border-slate-800'
              }`}>
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-800">
                  <div className="flex items-center space-x-2.5">
                    <div className={`p-2 rounded-xl border ${
                      isAnyComplianceLimitExceeded 
                        ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 animate-pulse' 
                        : 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                    }`}>
                      {isAnyComplianceLimitExceeded ? <AlertTriangle className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                    </div>
                    <div>
                      <div className="flex items-center space-x-2">
                        <h4 className="text-xs sm:text-sm font-bold text-white tracking-tight">
                          {language === 'my' 
                            ? 'MTO နှင့် မြန်မာနိုင်ငံတွင်း (Inward) ငွေလွှဲပမာဏ ကန့်သတ်ချက် စစ်ဆေးမှု' 
                            : 'MTO & Myanmar Domestic Inward Limit Verification'}
                        </h4>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                          {activeComplianceLimit.flagEmoji || '🌐'} {activeComplianceLimit.countryCode} ➔ 🇲🇲 MM
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        {language === 'my' 
                          ? `${activeComplianceLimit.mtoPartnerName || 'MTO Partner'} နှင့် မြန်မာနိုင်ငံတော်ဗဟိုဘဏ် (CBM) သတ်မှတ်ချက်` 
                          : `${activeComplianceLimit.mtoPartnerName || 'MTO Partner'} & Central Bank of Myanmar (CBM) Regulated Rules`}
                      </p>
                    </div>
                  </div>

                  {/* Status Indicator */}
                  <span className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-[11px] font-bold shrink-0 border shadow-xs ${
                    isAnyComplianceLimitExceeded
                      ? 'bg-gradient-to-r from-rose-600 to-red-700 text-white border-rose-400/50 animate-pulse'
                      : 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white border-emerald-400/50'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${isAnyComplianceLimitExceeded ? 'bg-white' : 'bg-emerald-200'}`} />
                    <span>
                      {isAnyComplianceLimitExceeded 
                        ? (language === 'my' ? '⚠️ ကန့်သတ်ချက် ကျော်လွန်နေပါသည်' : '⚠️ LIMIT EXCEEDED')
                        : (language === 'my' ? '✓ ကန့်သတ်ချက် အတွင်းရှိပါသည်' : '✓ WITHIN LIMITS')}
                    </span>
                  </span>
                </div>

                {/* 3 Metric Cards: MTO limit, Inward USD per Tx, Inward USD per Month */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Card 1: Sender MTO Currency Limit */}
                  <div className={`p-3.5 rounded-xl border flex flex-col justify-between ${
                    isMtoTxExceeded 
                      ? 'bg-rose-950/40 border-rose-600' 
                      : 'bg-slate-950/70 border-slate-800'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-slate-400 font-semibold truncate">1. Sender MTO Limit</span>
                        <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded font-mono ${
                          isMtoTxExceeded ? 'bg-rose-600 text-white' : 'bg-emerald-600/30 text-emerald-300'
                        }`}>
                          {isMtoTxExceeded ? 'EXCEEDED' : 'PASS'}
                        </span>
                      </div>
                      <div className="text-sm font-black text-amber-300 font-mono">
                        {Number(sendAmount || 0).toLocaleString()} <span className="text-xs text-slate-400 font-normal">/ {mtoLimitCap.toLocaleString()} {activeComplianceLimit.currency}</span>
                      </div>
                      
                      {/* Progress bar */}
                      <div className="w-full bg-slate-800 h-1.5 rounded-full mt-2 overflow-hidden">
                        <div 
                          className={`h-full transition-all duration-300 rounded-full ${
                            isMtoTxExceeded ? 'bg-rose-500' : 'bg-amber-400'
                          }`}
                          style={{ width: `${Math.min(100, ((Number(sendAmount || 0) / mtoLimitCap) * 100))}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-800/80 text-[11px]">
                      {isMtoTxExceeded ? (
                        <span className="text-rose-400 font-bold block">
                          +{mtoExceededBy.toLocaleString()} {activeComplianceLimit.currency} over limit!
                        </span>
                      ) : (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">{language === 'my' ? 'ကျန်ရှိခွင့်ပြုငွေ:' : 'Available:'}</span>
                          <span className="text-emerald-400 font-mono font-bold">
                            {mtoAvailableUnderLimit.toLocaleString()} {activeComplianceLimit.currency}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card 2: Inward Domestic USD Limit (Per Tx) */}
                  <div className={`p-3.5 rounded-xl border flex flex-col justify-between ${
                    isUsdTxExceeded 
                      ? 'bg-rose-950/40 border-rose-600' 
                      : 'bg-slate-950/70 border-slate-800'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-slate-400 font-semibold truncate">2. Inward USD / Single Tx</span>
                        <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded font-mono ${
                          isUsdTxExceeded ? 'bg-rose-600 text-white' : 'bg-emerald-600/30 text-emerald-300'
                        }`}>
                          {isUsdTxExceeded ? 'EXCEEDED' : 'PASS'}
                        </span>
                      </div>
                      <div className="text-sm font-black text-sky-400 font-mono">
                        ${effectiveUsdAmount.toFixed(2)} <span className="text-xs text-slate-400 font-normal">/ ${inwardUsdTxCap.toLocaleString()} USD</span>
                      </div>

                      {/* Progress bar */}
                      <div className="w-full bg-slate-800 h-1.5 rounded-full mt-2 overflow-hidden">
                        <div 
                          className={`h-full transition-all duration-300 rounded-full ${
                            isUsdTxExceeded ? 'bg-rose-500' : 'bg-sky-400'
                          }`}
                          style={{ width: `${Math.min(100, ((effectiveUsdAmount / inwardUsdTxCap) * 100))}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-800/80 text-[11px]">
                      {isUsdTxExceeded ? (
                        <span className="text-rose-400 font-bold block">
                          +${usdTxExceededBy.toFixed(2)} USD over limit!
                        </span>
                      ) : (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">{language === 'my' ? 'ကျန်ရှိခွင့်ပြုငွေ:' : 'Available:'}</span>
                          <span className="text-emerald-400 font-mono font-bold">
                            ${inwardUsdTxAvailable.toFixed(2)} USD
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card 3: Inward Domestic USD Limit (Per Month Quota) */}
                  <div className={`p-3.5 rounded-xl border flex flex-col justify-between ${
                    isUsdMonthlyExceeded 
                      ? 'bg-rose-950/40 border-rose-600' 
                      : 'bg-slate-950/70 border-slate-800'
                  }`}>
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-slate-400 font-semibold truncate">3. Inward USD / Month</span>
                        <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded font-mono ${
                          isUsdMonthlyExceeded ? 'bg-rose-600 text-white' : 'bg-emerald-600/30 text-emerald-300'
                        }`}>
                          {isUsdMonthlyExceeded ? 'EXCEEDED' : 'PASS'}
                        </span>
                      </div>
                      <div className="text-sm font-black text-indigo-300 font-mono">
                        ${projectedMonthlyUsd.toFixed(2)} <span className="text-xs text-slate-400 font-normal">/ ${inwardUsdMonthlyCap.toLocaleString()} USD</span>
                      </div>

                      {/* Progress bar */}
                      <div className="w-full bg-slate-800 h-1.5 rounded-full mt-2 overflow-hidden">
                        <div 
                          className={`h-full transition-all duration-300 rounded-full ${
                            isUsdMonthlyExceeded ? 'bg-rose-500' : 'bg-indigo-400'
                          }`}
                          style={{ width: `${Math.min(100, ((projectedMonthlyUsd / inwardUsdMonthlyCap) * 100))}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-800/80 text-[11px]">
                      {isUsdMonthlyExceeded ? (
                        <span className="text-rose-400 font-bold block">
                          +${usdMonthlyExceededBy.toFixed(2)} USD over monthly cap!
                        </span>
                      ) : (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-400">{language === 'my' ? 'လစဉ်ကျန်ရှိခွင့်ပြုငွေ:' : 'Monthly Quota:'}</span>
                          <span className="text-emerald-400 font-mono font-bold">
                            ${inwardUsdMonthlyAvailable.toFixed(2)} USD
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Exceeded Warning & Quick Auto-Adjust Action Row */}
                {isAnyComplianceLimitExceeded && (
                  <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/70 text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-bold text-white flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>
                          {language === 'my' 
                            ? 'စည်းမျဉ်းသတ်မှတ်ချက် ကျော်လွန်နေသဖြင့် လွှဲပို့ငွေပမာဏအား ပြန်လည်ညှိနှိုင်းပါ' 
                            : 'Remittance amount exceeds regulatory limits. Please adjust send amount:'}
                        </span>
                      </div>
                      <div className="text-[11px] text-rose-300 pl-5.5 space-y-0.5">
                        {isMtoTxExceeded && (
                          <p>&bull; {language === 'my' 
                            ? `MTO တစ်ကြိမ်ကန့်သတ်ငွေ ${mtoLimitCap.toLocaleString()} ${activeComplianceLimit.currency} ထက် ${mtoExceededBy.toLocaleString()} ${activeComplianceLimit.currency} ကျော်လွန်နေပါသည်` 
                            : `Exceeds ${activeComplianceLimit.currency} MTO limit by ${mtoExceededBy.toLocaleString()} ${activeComplianceLimit.currency}`}
                          </p>
                        )}
                        {isUsdTxExceeded && (
                          <p>&bull; {language === 'my' 
                            ? `CBM ပြည်တွင်း Inward တစ်ကြိမ်ဒေါ်လာကန့်သတ်ချက် ($${inwardUsdTxCap.toLocaleString()} USD) ထက် $${usdTxExceededBy.toFixed(2)} USD ကျော်လွန်နေပါသည်` 
                            : `Exceeds CBM single tx cap ($${inwardUsdTxCap.toLocaleString()} USD) by $${usdTxExceededBy.toFixed(2)} USD`}
                          </p>
                        )}
                        {isUsdMonthlyExceeded && (
                          <p>&bull; {language === 'my' 
                            ? `CBM ပြည်တွင်း Inward တစ်လတာဒေါ်လာကန့်သတ်ချက် ($${inwardUsdMonthlyCap.toLocaleString()} USD) ထက် $${usdMonthlyExceededBy.toFixed(2)} USD ကျော်လွန်နေပါသည်` 
                            : `Exceeds CBM monthly quota ($${inwardUsdMonthlyCap.toLocaleString()} USD) by $${usdMonthlyExceededBy.toFixed(2)} USD`}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isMtoTxExceeded && (
                        <button
                          type="button"
                          onClick={handleSetMaxMtoLimit}
                          className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white font-bold text-[11px] shadow-xs cursor-pointer active:scale-95"
                        >
                          Auto: Max MTO ({mtoLimitCap.toLocaleString()} {activeComplianceLimit.currency})
                        </button>
                      )}
                      {isUsdTxExceeded && (
                        <button
                          type="button"
                          onClick={handleSetMaxUsdLimit}
                          className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-sky-600 to-blue-700 hover:from-sky-500 hover:to-blue-600 text-white font-bold text-[11px] shadow-xs cursor-pointer active:scale-95"
                        >
                          Auto: Max USD ($5,000 USD)
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
          {/* END OF LEFT COLUMN */}

          {/* RIGHT COLUMN: Receiver Information & Purpose / Routing Details */}
          <div className="space-y-5">
            {/* LOWER FRAME: Receiver Information */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center">
                    <UserCheck2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                      {t.receiverInformation}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      {language === 'my' ? 'ငွေလက်ခံသူ၏ ကိုယ်ရေးအချက်အလက်များနှင့် လိပ်စာ' : 'Receiver identity, ID / Passport & destination country'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center space-x-2">
                  <span className="text-[11px] font-semibold text-sky-400 bg-sky-500/10 px-2.5 py-1 rounded-full border border-sky-500/20">
                    {language === 'my' ? 'ငွေလက်ခံသူ' : 'Receiver Details'}
                  </span>
                  <select
                    onChange={(e) => handleSelectReceiverCustomer(e.target.value)}
                    className="bg-slate-800 text-slate-300 text-xs rounded-lg px-2.5 py-1 border border-slate-700 focus:outline-none"
                    defaultValue=""
                  >
                    <option value="" disabled>{language === 'my' ? '-- ဖောက်သည် အမြန်ရွေးရန် --' : '-- Quick Load Customer --'}</option>
                    {db.customers.map(c => (
                      <option key={c.id} value={c.id}>{c.fullNameEn} ({c.nrcNumber || c.passportNumber || c.phone})</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Customer Profile Auto Search (customer_profiles table) for Receiver */}
              <div className="bg-slate-950/80 p-3.5 rounded-xl border border-sky-500/30 space-y-2 shadow-inner">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs font-bold text-sky-400 flex items-center gap-1.5">
                      <Search className="w-3.5 h-3.5 text-sky-400" />
                      <span>{language === 'my' ? 'ငွေလက်ခံသူ Customer အချက်အလက် အလိုအလျောက် ရှာဖွေဖြည့်သွင်းခြင်း' : 'Auto Search & Auto-Fill Receiver from customer_profiles'}</span>
                    </span>
                    <span className="text-[10px] bg-sky-500/15 text-sky-300 font-mono font-bold px-2 py-0.5 rounded border border-sky-500/30">
                      customer_profiles ({db.customers.length})
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {language === 'my' ? '🔍 Contain ရှာဖွေမှု (အမည်၊ ဖုန်း၊ NRC၊ Passport)' : '🔍 Search by Contain (Name, Phone, NRC, Passport)'}
                  </span>
                </div>

                <CustomerSearchAutoFill
                  label={language === 'my' ? 'ငွေလက်ခံသူ Customer ရှာရန်' : 'Receiver Customer Profile'}
                  placeholder={language === 'my' ? '🔍 အမည်၊ ဖုန်း၊ NRC သို့မဟုတ် Passport နံပါတ် ရိုက်ထည့်ရှာပါ (Auto Search & Fill)...' : '🔍 Search Receiver by Name, Phone, NRC, Passport...'}
                  onSelectCustomer={handleSelectReceiverCustomer}
                  selectedCustomer={selectedReceiverCustomer}
                  onClearCustomer={handleClearReceiverCustomer}
                  language={language}
                  themeColor="sky"
                  localCustomers={db.customers}
                  roleTag="RECEIVER"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {/* 1. Destination Country */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">
                    {language === 'my' ? 'လက်ခံမည့်နိုင်ငံ (Destination Country)' : 'Destination Country'}
                  </label>
                  <select
                    value={receiverCountryCode}
                    onChange={(e) => {
                      const newCountry = e.target.value;
                      setReceiverCountryCode(newCountry);
                      const country = db.countries.find(c => c.code === newCountry);
                      if (country && country.currencyCode) {
                        setTargetCurrency(country.currencyCode);
                      }
                      // Auto-select destination branch in the receiver's country if available
                      const destBranch = db.branches.find(b => b.countryCode === newCountry && b.id !== sendingBranchId);
                      if (destBranch) {
                        setPayoutBranchId(destBranch.id);
                      }
                    }}
                    disabled={scope === 'DOMESTIC'}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-sky-500 focus:outline-none disabled:opacity-60"
                  >
                    {db.countries.map(c => (
                      <option key={c.id} value={c.code}>{c.flagEmoji} {language === 'my' ? c.nameMm : c.nameEn}</option>
                    ))}
                  </select>
                </div>

                {/* 2. Name */}
                <div className="relative">
                  <label className="block text-slate-400 mb-1 font-medium">
                    {language === 'my' ? 'အမည် (Name)' : 'Name'} *
                  </label>
                  <input
                    type="text"
                    required
                    value={receiverName}
                    onChange={(e) => {
                      setReceiverName(e.target.value);
                      if (selectedReceiverCustomer && e.target.value !== selectedReceiverCustomer.fullNameEn) {
                        setSelectedReceiverCustomer(null);
                      }
                    }}
                    placeholder="e.g. Somchai Prasert / Ma Su Myat"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                  />

                  {/* Inline suggestions popup when typing in Receiver Name */}
                  {receiverNameSuggestions.length > 0 && (
                    <div className="absolute z-30 left-0 right-0 mt-2 bg-slate-900/98 backdrop-blur-md border-2 border-sky-500/80 rounded-2xl shadow-2xl p-2 space-y-1 divide-y divide-slate-800">
                      <div className="text-xs text-white font-bold px-2 py-1 flex items-center justify-between border-b border-slate-700/80 pb-1.5">
                        <span className="flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                          <span>{language === 'my' ? 'customer_profiles တွင် ကိုက်ညီသူများ (Auto-Fill):' : 'Matching customer_profiles (Click to Auto-Fill):'}</span>
                        </span>
                        <span className="text-[11px] text-sky-300 bg-sky-500/20 border border-sky-500/40 px-2 py-0.5 rounded-full font-mono font-bold">{receiverNameSuggestions.length} found</span>
                      </div>
                      <div className="space-y-1 pt-1">
                        {receiverNameSuggestions.map((cust) => (
                          <button
                            key={cust.id}
                            type="button"
                            onClick={() => handleSelectReceiverCustomer(cust)}
                            className="w-full text-left px-3 py-2 rounded-xl hover:bg-gradient-to-r hover:from-sky-600 hover:via-sky-600 hover:to-blue-600 hover:text-white text-xs flex items-center justify-between group transition-all cursor-pointer hover:shadow-lg hover:ring-2 hover:ring-sky-300/80 hover:scale-[1.005]"
                          >
                            <div className="min-w-0 pr-2">
                              <div className="flex items-center gap-2">
                                <span className="font-extrabold text-white group-hover:text-white group-hover:drop-shadow-xs text-sm truncate">{cust.fullNameEn}</span>
                                {cust.fullNameMm && <span className="text-slate-400 group-hover:text-sky-100 text-xs font-semibold truncate">({cust.fullNameMm})</span>}
                                <span className="text-[10px] px-1.5 py-0.5 rounded font-mono font-bold bg-slate-800 group-hover:bg-white/20 text-slate-300 group-hover:text-white border border-slate-700 group-hover:border-white/40">
                                  {cust.customerCode || 'CUST'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 group-hover:text-sky-50 flex flex-wrap items-center gap-2.5 mt-1">
                                {cust.phone && <span className="font-medium group-hover:text-white font-mono">📞 {cust.phone}</span>}
                                {cust.nrcNumber && <span className="text-amber-400 group-hover:text-slate-950 group-hover:bg-amber-400 group-hover:px-1.5 group-hover:py-0.5 group-hover:rounded font-bold font-mono">🆔 {cust.nrcNumber}</span>}
                                {cust.passportNumber && <span className="text-sky-400 group-hover:text-slate-950 group-hover:bg-cyan-100 group-hover:px-1.5 group-hover:py-0.5 group-hover:rounded font-bold font-mono">🛂 {cust.passportNumber}</span>}
                              </div>
                            </div>
                            <span className="shrink-0 text-xs bg-sky-600 group-hover:bg-white text-white group-hover:text-sky-900 font-extrabold px-3 py-1.5 rounded-lg shadow-md group-hover:ring-1 group-hover:ring-sky-200 flex items-center gap-1.5 transition-all">
                              <Check className="w-3.5 h-3.5" />
                              <span>{language === 'my' ? 'တန်းဖြည့်မည်' : 'Fill'}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. Occupation */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">
                    {language === 'my' ? 'အလုပ်အကိုင် (Occupation)' : 'Occupation'}
                  </label>
                  <input
                    type="text"
                    value={receiverOccupation}
                    onChange={(e) => setReceiverOccupation(e.target.value)}
                    placeholder={language === 'my' ? 'အလုပ်အကိုင်' : 'e.g. Company Staff / Business'}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                {/* 4. NRC / Passport */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">
                    {language === 'my' ? 'မှတ်ပုံတင် / နိုင်ငံကူးလက်မှတ် (NRC / Passport)' : 'NRC / Passport'} {receiverMatch ? <span className="text-rose-400 font-bold">(FLAGGED)</span> : ''}
                  </label>
                  <input
                    type="text"
                    value={receiverNrc}
                    onChange={(e) => setReceiverNrc(e.target.value)}
                    placeholder="12/BAHANA(N)291840 or Passport No"
                    className={`w-full bg-slate-800 border rounded-xl px-3 py-2 text-white font-mono placeholder-slate-500 focus:outline-none ${
                      receiverMatch ? 'border-rose-500 bg-rose-950/30' : 'border-slate-700 focus:border-sky-500'
                    }`}
                  />
                </div>

                {/* 5. Date of Birth (DD/MM/YYYY) */}
                <div>
                  <DobDatePicker
                    id="receiver-dob-entry"
                    label={language === 'my' ? 'မွေးသက္ကရာဇ် (Date of Birth - DD/MM/YYYY)' : 'Date of Birth (DD/MM/YYYY)'}
                    placeholder="DD/MM/YYYY"
                    value={receiverDateOfBirth}
                    onChange={(formattedDob) => setReceiverDateOfBirth(formattedDob)}
                    language={language}
                  />
                </div>

                {/* 6. Father Name */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">
                    {language === 'my' ? 'အဘအမည် (Father Name)' : 'Father Name'}
                  </label>
                  <input
                    type="text"
                    value={receiverFatherName}
                    onChange={(e) => setReceiverFatherName(e.target.value)}
                    placeholder={language === 'my' ? 'အဘအမည်' : 'e.g. U Mya Maung'}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                {/* 7. Phone No */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">
                    {language === 'my' ? 'ဖုန်းနံပါတ် (Phone No)' : 'Phone No'} *
                  </label>
                  <input
                    type="text"
                    required
                    value={receiverPhone}
                    onChange={(e) => setReceiverPhone(e.target.value)}
                    placeholder="+66-89-123-9988"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                {/* 8. Address */}
                <div>
                  <label className="block text-slate-400 mb-1 font-medium">
                    {language === 'my' ? 'နေရပ်လိပ်စာ (Address)' : 'Address'}
                  </label>
                  <input
                    type="text"
                    value={receiverAddress}
                    onChange={(e) => setReceiverAddress(e.target.value)}
                    placeholder="Pratunam Market, Ratchathewi, Bangkok, Thailand"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

        {/* Section 4: Purpose, Method, Bank Partner & Attachment */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-sm space-y-4">
          <h3 className="text-sm font-bold text-white uppercase tracking-wider pb-3 border-b border-slate-800">
            {language === 'my' ? 'ငွေလွှဲရည်ရွယ်ချက် နှင့် ထုတ်ပေးမည့် ပုံစံ' : 'Purpose & Routing Details'}
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            {/* Sending Branch */}
            <div className="flex flex-col">
              <div className="flex items-center justify-between h-[26px] mb-1.5">
                <label className="text-slate-400 font-medium flex items-center gap-1">
                  <span>{language === 'my' ? 'ငွေလွှဲပေးပို့သည့် ဘဏ်ခွဲ (Sending Branch)' : 'Sending Branch'}</span>
                  <span className="text-slate-400 font-bold">*</span>
                </label>
              </div>
              <select
                value={sendingBranchId}
                onChange={(e) => setSendingBranchId(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white focus:border-sky-500 focus:outline-none font-medium h-[42px]"
              >
                {db.branches.map(b => {
                  const bCountry = db.countries.find(c => c.code === b.countryCode);
                  return (
                    <option key={b.id} value={b.id}>
                      {bCountry?.flagEmoji || '🌐'} {b.code} - {b.nameEn} ({b.city})
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Receiving Branch (For Both Domestic & International Remittance with Auto-Dispatch) */}
            <div className="flex flex-col">
              <div className="flex items-center justify-between h-[26px] mb-1.5 gap-2">
                <label className="text-amber-400 font-semibold flex items-center gap-1 min-w-0">
                  <span className="truncate">{language === 'my' ? 'လက်ခံထုတ်ယူမည့် ဘဏ်ခွဲ (Receive Branch)' : 'Receive Branch (Destination)'}</span>
                  <span className="text-amber-400 font-bold shrink-0">*</span>
                </label>
                <span className="shrink-0 text-[10px] text-emerald-400 font-mono font-bold bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 rounded whitespace-nowrap leading-none">
                  Auto Inward Dispatch
                </span>
              </div>
              <select
                value={payoutBranchId}
                onChange={(e) => setPayoutBranchId(e.target.value)}
                className="w-full bg-slate-800 border border-amber-500/50 rounded-xl px-3 py-2.5 text-white focus:border-amber-400 focus:outline-none font-semibold text-xs shadow-inner h-[42px]"
              >
                {db.branches.map(b => {
                  const bCountry = db.countries.find(c => c.code === b.countryCode);
                  const isCurrent = b.id === sendingBranchId;
                  return (
                    <option key={b.id} value={b.id} disabled={isCurrent}>
                      {bCountry?.flagEmoji || '🌐'} {b.code} - {b.nameEn} ({b.city}) {isCurrent ? `(${language === 'my' ? 'ပို့မည့်ဘဏ်ခွဲဖြစ်နေပါသည်' : 'Current Sending Branch'})` : ''}
                    </option>
                  );
                })}
              </select>
              <p className="text-[10px] text-amber-300/80 mt-1">
                {language === 'my' 
                  ? '💡 Approve ပြီး Send နှိပ်ပါက ဤလက်ခံဘဏ်ခွဲ Inward သို့ Auto ဝင်ပြီး Payout Cash ထုတ်ပေးနိုင်ပါမည်'
                  : '💡 Once approved & sent, arrives automatically in this branch Inward for cash payout'}
              </p>
            </div>

            {/* Purpose of Remittance */}
            <div>
              <label className="block text-slate-400 mb-1 font-medium">
                {language === 'my' ? 'ငွေလွှဲရည်ရွယ်ချက် (Purpose of Remittance)' : 'Purpose of Remittance'} *
              </label>
              <select
                value={purposeId}
                onChange={(e) => setPurposeId(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white focus:border-sky-500 focus:outline-none"
              >
                {db.purposes.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.code} - {language === 'my' ? p.nameMm : p.nameEn}
                  </option>
                ))}
              </select>
            </div>

            {/* Payout Method */}
            <div>
              <label className="block text-slate-400 mb-1 font-medium">
                {language === 'my' ? 'ငွေထုတ်ပေးမည့်ပုံစံ (Payout Method)' : 'Payout Method'}
              </label>
              <select
                value={payoutMethod}
                onChange={(e) => setPayoutMethod(e.target.value as PayoutMethod)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white focus:border-sky-500 focus:outline-none"
              >
                <option value="CASH_PICKUP">{t.cashPickup}</option>
                <option value="BANK_ACCOUNT">{t.bankAccount}</option>
                <option value="MOBILE_WALLET">{t.mobileWallet}</option>
              </select>
            </div>

            {/* Partner Bank / Agent */}
            <div className="sm:col-span-2">
              <label className="block text-slate-400 mb-1 font-medium">
                {language === 'my' ? 'မိတ်ဖက်ဘဏ် / အေးဂျင့် (Partner Bank/ Agent)' : 'Partner Bank/ Agent'}
              </label>
              <select
                value={partnerCompanyId}
                onChange={(e) => setPartnerCompanyId(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-white focus:border-sky-500 focus:outline-none"
              >
                {db.companies.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.code} - {language === 'my' ? c.nameMm : c.nameEn} ({c.type})
                  </option>
                ))}
              </select>
            </div>

            {/* Note / Memo */}
            <div className="sm:col-span-2">
              <label className="block text-slate-400 mb-1 font-medium">
                {language === 'my' ? 'မှတ်ချက် (Note / Memo)' : 'Note / Memo'}
              </label>
              <input
                type="text"
                value={senderNote}
                onChange={(e) => setSenderNote(e.target.value)}
                placeholder="e.g. Overseas education fee payment NUS Fall Semester"
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Detailed Branch Information Banner */}
          {(() => {
            const curBranch = db.branches.find(b => b.id === sendingBranchId) || db.branches[0];
            if (!curBranch) return null;
            return (
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-start space-x-3">
                  <div className="w-9 h-9 rounded-xl bg-[#D1F2EB] text-black border border-[#85D4C3] flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                    <Building2 className="w-4 h-4 text-black" />
                  </div>
                  <div>
                    <div className="flex items-center space-x-2">
                      <span className="font-bold text-white text-sm">
                        {language === 'my' && curBranch.nameMm ? `${curBranch.nameMm} (${curBranch.nameEn})` : curBranch.nameEn}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#D1F2EB] text-black border border-[#85D4C3] font-mono text-[10px] font-bold">
                        {curBranch.code}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#D1F2EB] text-black border border-[#85D4C3] text-[10px] font-bold">
                        {curBranch.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400 text-xs mt-1.5">
                      <span className="flex items-center space-x-1">
                        <MapPin className="w-3.5 h-3.5 text-black" />
                        <span>{curBranch.address}, {curBranch.city}</span>
                      </span>
                      <span className="flex items-center space-x-1">
                        <Phone className="w-3.5 h-3.5 text-black" />
                        <span className="font-mono text-slate-300 font-semibold">{curBranch.phone}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-right text-xs text-slate-400 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 sm:border-l border-slate-800 sm:pl-4">
                  <span className="text-slate-500 block text-[11px]">{language === 'my' ? 'ဘဏ်ခွဲ မန်နေဂျာ' : 'Branch Manager'}</span>
                  <span className="font-bold text-slate-200">{curBranch.managerName}</span>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>

        {/* Submit & Action Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-4 shadow-lg">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center space-x-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800 font-mono">
              <span className="text-slate-400">{language === 'my' ? 'ပေးချေရမည့်စုစုပေါင်း:' : 'Total Payable:'}</span>
              <strong className="text-white font-bold">{totalPayableAmount.toLocaleString()} {sourceCurrency}</strong>
            </div>
            <span className="text-slate-600 hidden sm:inline">➜</span>
            <div className="flex items-center space-x-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-emerald-500/30 font-mono">
              <span className="text-slate-400">{language === 'my' ? 'လက်ခံရရှိငွေ:' : 'Receive:'}</span>
              <strong className="text-emerald-400 font-bold">{calculatedReceiveAmount.toLocaleString()} {targetCurrency}</strong>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="flex items-center justify-center space-x-2 px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-lg shadow-emerald-950/40 transition-all hover:scale-[1.02] disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>{isSubmitting ? 'Submitting...' : t.submitForApproval}</span>
          </button>
        </div>
      </form>

      {/* Generated Voucher Modal upon creation */}
      <VoucherModal
        isOpen={!!createdTx}
        transaction={createdTx}
        onClose={() => setCreatedTx(null)}
      />

      {/* Document Lightbox Modal for Enlarge & Inspection */}
      <DocumentLightboxModal
        isOpen={!!lightboxDoc?.isOpen}
        onClose={() => setLightboxDoc(null)}
        docTitle={lightboxDoc?.title || ''}
        docUrl={lightboxDoc?.url}
        docName={lightboxDoc?.name}
        docSize={lightboxDoc?.size}
        docType={lightboxDoc?.type || "image/svg+xml"}
        idNumber={lightboxDoc?.idNumber}
      />
    </div>
  );
};
