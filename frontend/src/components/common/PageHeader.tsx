import { useState } from "react";
import { HelpCircle, X } from "lucide-react";

interface PageHeaderProps {
  title: string;
  description?: string;
  helpText?: string;
  action?: React.ReactNode;
}

export default function PageHeader({
  title,
  description,
  helpText,
  action,
}: PageHeaderProps) {
  const [showHelp, setShowHelp] = useState(false);

  return (
    <div className="mb-4 rounded-[14px] border border-[#ECEEF2] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(17,24,39,0.04)] font-sans space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-ink">
              {title}
            </h1>
            {helpText && (
              <button
                type="button"
                onClick={() => setShowHelp((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-ink-muted hover:text-ink hover:border-primary/40 transition cursor-pointer"
                title="How this page works"
              >
                <HelpCircle size={12} className="text-primary" />
                <span>Guide</span>
              </button>
            )}
          </div>

          {description && (
            <p className="mt-0.5 text-xs sm:text-sm text-ink-muted">
              {description}
            </p>
          )}
        </div>

        {action}
      </div>

      {helpText && showHelp && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs text-ink-muted">
          <p className="leading-relaxed">{helpText}</p>
          <button
            type="button"
            onClick={() => setShowHelp(false)}
            className="text-ink-subtle hover:text-ink cursor-pointer shrink-0 mt-0.5"
            aria-label="Close guide"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}