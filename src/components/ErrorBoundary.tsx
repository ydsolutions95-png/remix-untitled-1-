import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'حدث خطأ غير متوقع في النظام' };
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          friendly = `تعذر تنفيذ العملية (${parsed.operationType || ''} على ${parsed.path || ''}): ${parsed.error}`;
        }
      } catch {
        // plain string message
      }

      return (
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6" dir="rtl">
          <div className="max-w-lg w-full bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-700 dark:text-rose-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 className="text-lg font-bold">تنبيه النظام المحاسبي</h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-[#a8bcb4] leading-relaxed break-words">{friendly}</p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                إعادة تحميل النظام
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
