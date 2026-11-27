import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeMode } from '@/contexts/ThemeContext';
import { cn } from '@/utils/format';

export function ThemeSwitcher({ className }: { className?: string }) {
  const { mode, resolvedTheme, darkModeEnabled, setMode } = useTheme();

  const options: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
    { value: 'system', label: 'System', icon: Monitor },
  ];

  return (
    <div
      className={cn('inline-flex items-center rounded-full border border-current/20 p-0.5', className)}
      role="radiogroup"
      aria-label="Theme"
    >
      {options.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={mode === value}
          disabled={value === 'dark' && !darkModeEnabled}
          aria-label={`${label} theme`}
          title={`${label} theme`}
          onClick={() => setMode(value)}
          className={cn(
            'flex h-7 w-7 items-center justify-center rounded-full transition-colors',
            mode === value
              ? 'bg-button text-button-text'
              : 'text-current opacity-70 hover:opacity-100'
          )}
        >
          <Icon size={14} strokeWidth={1.5} />
        </button>
      ))}
      <span className="sr-only">Current theme: {resolvedTheme}</span>
    </div>
  );
}
